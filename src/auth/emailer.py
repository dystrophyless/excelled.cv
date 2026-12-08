import asyncio
import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import uuid4

import resend
from resend.exceptions import InvalidApiKeyError, ResendError

from src.auth.exceptions import EmailDeliveryError
from src.config import settings

resend.api_key = settings.resend_api_key.get_secret_value()


def capture_sender(directory: Path):
    directory.mkdir(parents=True, exist_ok=True)

    def write(name: str, payload: dict) -> None:
        temp_path = None
        try:
            with NamedTemporaryFile(dir=directory, suffix=".tmp", mode="w", encoding="utf-8", delete=False) as stream:
                temp_path = Path(stream.name)
                json.dump(payload, stream, ensure_ascii=False)
            temp_path.replace(directory / f"{name}.json")
        finally:
            if temp_path is not None:
                temp_path.unlink(missing_ok=True)

    async def capture(to: str, subject: str, html: str, *, idempotency_key: str | None = None,
                      timeout: float | None = None) -> None:
        name = idempotency_key or f"auth-email-{uuid4()}"
        if not re.fullmatch(r"[A-Za-z0-9-]{1,128}", name):
            raise ValueError("Invalid capture message identifier.")
        async with asyncio.timeout(timeout):
            await asyncio.to_thread(write, name, {"to": to, "subject": subject, "html": html})

    return capture


async def _send_email(to: str, subject: str, html: str, *, idempotency_key: str | None = None,
                      timeout: float | None = None) -> None:
    if settings.email_capture_dir is not None:
        await capture_sender(settings.email_capture_dir)(to, subject, html, idempotency_key=idempotency_key, timeout=timeout)
        return
    params = {"from": settings.resend_from_email, "to": [to], "subject": subject, "html": html}
    try:
        async with asyncio.timeout(timeout):
            if idempotency_key is None:
                await resend.Emails.send_async(params)
            else:
                await resend.Emails.send_async(params, {"idempotency_key": idempotency_key})
    except InvalidApiKeyError:
        # Preserve the auth API's distinction between provider failure and misconfiguration.
        raise
    except ResendError as exc:
        try:
            status_code = int(exc.code)
        except (ValueError, TypeError):
            status_code = None
        raise EmailDeliveryError(status_code=status_code) from exc


async def send_password_reset_email(to: str, code: str):
    subject = "Reset your password"
    html = f"""
    <html>
        <body>
            <p>We received a request to reset your password. Use this code to continue:</p>
            <h2>{code}</h2>
            <p>This code will expire in 10 minutes. If you did not ask for it, ignore this email: your password stays the same.</p>
        </body>
    </html>
    """
    await _send_email(to, subject, html)


async def send_verification_email(to: str, code: str):
    subject = "Verify your email"
    html = f"""
    <html>
        <body>
            <p>Thank you for signing up! Please use the following code to verify your email address:</p>
            <h2>{code}</h2>
            <p>This code will expire in 10 minutes.</p>
        </body>
    </html>
    """
    await _send_email(to, subject, html)
