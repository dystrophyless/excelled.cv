"""Durable and ordered application status notifications (012 R6)."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from html import escape
from ipaddress import ip_address
from typing import Literal
from uuid import UUID, uuid4

from resend.exceptions import InvalidApiKeyError
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from src.applications.models import ApplicationEmail
from src.applications.schemas import InterviewIn
from src.auth import emailer
from src.auth.exceptions import EmailDeliveryError
from src.config import settings
from src.database import SessionMaker

EmailKind = Literal["interview", "interview_updated", "offer", "hired", "rejected"]
Sender = Callable[..., Awaitable[None]]
POLL_SECONDS = 5
SEND_TIMEOUT = 30
_LEASE = timedelta(minutes=2)
_RETENTION = timedelta(days=30)
_BATCH_SIZE = 10
_RETRY_SECONDS = (30, 120, 600, 3600, 21600)
_LABELS = {"interview": "Interview", "interview_updated": "Interview updated", "offer": "Offer",
           "hired": "Hired", "rejected": "Not selected"}
logger = logging.getLogger(__name__)


async def enqueue(
    db: AsyncSession, *, application_id: int, version: int, kind: EmailKind, recipient: str,
    vacancy_title: str, company_name: str, interview: InterviewIn | None,
) -> None:
    snapshot = {"vacancy_title": vacancy_title, "company_name": company_name}
    if interview is not None:
        offset = interview.at.utcoffset()
        snapshot["interview"] = {"at": interview.at.isoformat(), "offset_minutes": int(offset.total_seconds() / 60),
                                 "location": interview.location, "note": interview.note}
    moment = (await db.execute(select(func.clock_timestamp()))).scalar_one()
    db.add(ApplicationEmail(application_id=application_id, version=version, kind=kind, recipient=recipient,
                            content=snapshot, created_at=moment, next_attempt_at=moment))


@dataclass(frozen=True)
class _Claim:
    id: int
    application_id: int
    kind: str
    recipient: str
    content: dict
    attempts: int
    token: UUID


def _open(entity):
    return entity.sent_at.is_(None), entity.failed_at.is_(None)


async def _claim_batch() -> list[_Claim]:
    async with SessionMaker.begin() as db:
        now = (await db.execute(select(func.clock_timestamp()))).scalar_one()
        await db.execute(delete(ApplicationEmail).where(or_(ApplicationEmail.sent_at < now - _RETENTION,
                                                            ApplicationEmail.failed_at < now - _RETENTION)))
        earlier = aliased(ApplicationEmail)
        an_earlier_open_email = select(earlier.id).where(
            earlier.application_id == ApplicationEmail.application_id, earlier.id < ApplicationEmail.id, *_open(earlier),
        ).correlate(ApplicationEmail).exists()
        due = (await db.scalars(
            select(ApplicationEmail).where(
                *_open(ApplicationEmail), ApplicationEmail.next_attempt_at <= now, ~an_earlier_open_email,
                or_(ApplicationEmail.locked_until.is_(None), ApplicationEmail.locked_until <= now),
            ).order_by(ApplicationEmail.next_attempt_at, ApplicationEmail.id).limit(_BATCH_SIZE)
            .with_for_update(skip_locked=True, of=ApplicationEmail)
        )).all()
        claims = []
        for item in due:
            token = uuid4()
            item.claim_token = token
            item.locked_until = now + _LEASE
            claims.append(_Claim(item.id, item.application_id, item.kind, item.recipient, item.content, item.attempts, token))
        return claims


def _render(claim: _Claim) -> tuple[str, str]:
    label = _LABELS[claim.kind]
    title = escape(claim.content["vacancy_title"])
    company = escape(claim.content["company_name"])
    sections = [f"<p>Your application for <strong>{title}</strong> at {company} has an update: {label}.</p>"]
    if interview := claim.content.get("interview"):
        offset = interview["offset_minutes"]
        hours, minutes = divmod(abs(offset), 60)
        zone = f"UTC{'+' if offset >= 0 else '-'}{hours:02d}:{minutes:02d}"
        moment = datetime.fromisoformat(interview["at"]).strftime("%Y-%m-%d, %H:%M")
        sections.append(f'<p>Interview: {moment} ({zone})<br>Location: {escape(interview["location"])}</p>')
        if interview["note"]:
            sections.append(f'<p>{escape(interview["note"])}</p>')
    url = escape(f"{settings.frontend_origin.rstrip('/')}/app/applications", quote=True)
    sections.append(f'<p><a href="{url}">View your applications</a></p>')
    return f"Application update: {label}", "<html><body>" + "".join(sections) + "</body></html>"


async def _finalize(claim: _Claim, outcome: Literal["sent", "retry", "failed"]) -> None:
    attempts = claim.attempts + 1
    values = {"attempts": attempts, "locked_until": None, "claim_token": None}
    match outcome:
        case "sent":
            values.update(sent_at=func.clock_timestamp(), recipient=None, content=None)
        case "failed":
            values["failed_at"] = func.clock_timestamp()
        case "retry":
            delay = _RETRY_SECONDS[min(attempts, len(_RETRY_SECONDS)) - 1]
            values["next_attempt_at"] = func.clock_timestamp() + timedelta(seconds=delay)
    async with SessionMaker.begin() as db:
        completed = (await db.execute(
            update(ApplicationEmail).where(ApplicationEmail.id == claim.id, ApplicationEmail.claim_token == claim.token)
            .values(**values).returning(ApplicationEmail.id)
        )).scalar_one_or_none()
    if completed is None:
        return  # The lease was reclaimed; this worker no longer owns the row.
    if outcome == "failed":
        logger.error("application_email_failed application_id=%s", claim.application_id)
    elif outcome == "retry" and attempts >= 6 and (attempts - 6) % 4 == 0:
        logger.warning("application_email_retrying application_id=%s attempts=%s", claim.application_id, attempts)


async def _deliver(claim: _Claim, sender: Sender) -> None:
    outcome = "sent"
    try:
        subject, html = _render(claim)
        async with asyncio.timeout(SEND_TIMEOUT):
            await sender(claim.recipient, subject, html, idempotency_key=f"application-email-{claim.id}", timeout=SEND_TIMEOUT)
    except (EmailDeliveryError, InvalidApiKeyError) as error:
        status_code = error.status_code if isinstance(error, EmailDeliveryError) else 401
        outcome = "failed" if status_code is not None and 400 <= status_code < 500 and status_code != 429 else "retry"
    except Exception:
        # An upstream exception may contain addresses, headers or interview text. Never log it.
        outcome = "retry"
    await _finalize(claim, outcome)


def _remote_host(host: str | None) -> bool:
    if not host or host.rstrip(".").lower() == "localhost":
        return False
    try:
        address = ip_address(host)
    except ValueError:
        return not host.startswith("/")
    mapped = getattr(address, "ipv4_mapped", None)
    return not address.is_loopback and not address.is_unspecified and not (mapped and mapped.is_loopback)


def _production_worker_allowed() -> bool:
    url = make_url(settings.database_url)
    # The production compose service uses the remote `novio` DB; loopback and isolated
    # development/test databases never qualify, even if ENVIRONMENT is misconfigured.
    return (
        settings.environment == "production" and url.database == "novio"
        and _remote_host(url.host)
        and not {"host", "hostaddr", "dbname", "service"}.intersection(url.query)
    )


def build_sender() -> Sender | None:
    if settings.email_capture_dir is not None:
        return emailer.capture_sender(settings.email_capture_dir)
    return emailer._send_email if _production_worker_allowed() else None


async def run_once(sender: Sender | None = None) -> int:
    sender = build_sender() if sender is None else sender
    if sender is None:
        return 0
    claims = await _claim_batch()
    # One in-flight delivery per application; the database orders them across worker processes.
    async with asyncio.TaskGroup() as group:
        for claim in claims:
            group.create_task(_deliver(claim, sender))
    return len(claims)


async def run_loop(sender: Sender) -> None:
    while True:
        try:
            await run_once(sender)
        except Exception:
            logger.error("application_email_worker_error")
        await asyncio.sleep(POLL_SECONDS)
