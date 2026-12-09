import asyncio
import logging
import re
import sys

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from urllib.parse import unquote, urlsplit

from fastapi import FastAPI, Request
from fastapi.concurrency import asynccontextmanager
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, PlainTextResponse

from src.applications import outbox
from src.applications.employer_router import router as employer_applications_router
from src.applications.student_router import router as student_applications_router
from src.auth.router import router as auth_router
from src.candidates.router import router as candidates_router
from src.career.router import router as career_router
from src.career.service import CareerService
from src.catalog.router import router as catalog_router
from src.config import settings
from src.cv.router import router as cv_router
from src.matching.reasons import ReasonService
from src.matching.router import router as matching_router
from src.opportunities.router import router as opportunities_router
from src.profile_analysis.router import router as profile_analysis_router
from src.profile_analysis.service import ProfileAnalysisService
from src.profiles.router import router as profiles_router
from src.database import async_engine
from src.skills.router import router as skills_router
from src.student_skills.analysis import AnalysisService
from src.student_skills.router import router as student_skills_router
from src.users.router import router as users_router
from src.vacancies.router import router as vacancies_router

STATE_CHANGING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
PRIVATE_BASES = (
    "/api/student/skills", "/api/student/profile-analysis", "/api/student/matches", "/api/student/opportunities",
    "/api/student/profile/visibility",
)

VACANCY_PROJECTION_PATH = re.compile(r"/api/company/vacancies(?:/[^/]+(?:/status)?)?/?")
APPLICATIONS_BASE = "/api/student/applications"
CAREER_BASE = "/api/student/career"
APPLY_PATH = re.compile(r"/api/student/opportunities/[^/]+/application(?:/|$)")
APPLICANTS_PATH = re.compile(r"/api/company/vacancies/[^/]+/applicants(?:/|$)")
PIPELINE_PATH = re.compile(r"/api/company/vacancies/[^/]+/(?:candidates|applicants)(?:/|$)")
logger = logging.getLogger(__name__)


class _PipelineAccessLogFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        # Uvicorn supplies (client, method, path with query, HTTP version, status).
        args = record.args
        if isinstance(args, tuple) and len(args) == 5 and isinstance(args[2], str):
            path, separator, _ = args[2].partition("?")
            if separator:
                decoded = unquote(path)
                if PIPELINE_PATH.match(decoded) or _is_career_path(decoded):
                    record.args = (*args[:2], path, *args[3:])
        return True


_pipeline_access_log_filter = _PipelineAccessLogFilter()


@asynccontextmanager
async def lifespan(application: FastAPI):
    sender = outbox.build_sender()
    access_log = logging.getLogger("uvicorn.access")
    access_log.addFilter(_pipeline_access_log_filter)
    worker = None
    if sender is None:
        logger.warning("Application email worker disabled outside production; set EMAIL_CAPTURE_DIR to capture messages locally.")
    else:
        worker = asyncio.create_task(outbox.run_loop(sender), name="application-email-outbox")
    try:
        yield
    finally:
        access_log.removeFilter(_pipeline_access_log_filter)
        if worker is not None:
            worker.cancel()
            await asyncio.gather(worker, return_exceptions=True)
        # Background workers use the engine: cancel and await them before disposing it (007 research R4).
        await asyncio.gather(
            application.state.skill_analysis.shutdown(),
            application.state.profile_analysis.shutdown(),
            application.state.career.shutdown(),
            application.state.match_reasons.shutdown(),
        )
        await async_engine.dispose()


app = FastAPI(lifespan=lifespan)
# Created at import so that clients which skip the lifespan (tests) also have it.
app.state.skill_analysis = AnalysisService()
app.state.match_reasons = ReasonService()
app.state.profile_analysis = ProfileAnalysisService()
app.state.career = CareerService()


def _is_application_path(path: str) -> bool:
    return (
        path == APPLICATIONS_BASE or path.startswith(APPLICATIONS_BASE + "/")
        or bool(APPLY_PATH.match(path) or APPLICANTS_PATH.match(path))
    )


def _is_career_path(path: str) -> bool:
    return path == CAREER_BASE or path.startswith(CAREER_BASE + "/")


def _is_private(path: str) -> bool:
    return (
        _is_application_path(path) or _is_career_path(path)
        or bool(VACANCY_PROJECTION_PATH.fullmatch(path) or PIPELINE_PATH.match(path))
        or any(path == base or path.startswith(base + "/") for base in PRIVATE_BASES)
    )


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    career = _is_career_path(request.url.path)
    if not (_is_application_path(request.url.path) or career):
        return await request_validation_exception_handler(request, exc)
    # Context and input can carry personal data, including from a nested interview body.
    detail = [{key: error[key] for key in ("loc", "msg", "type")} for error in exc.errors()]
    if career:
        for error in detail:
            if error["type"] == "extra_forbidden":
                # Unknown field names are user input, too.
                error["loc"] = error["loc"][:-1]
    return JSONResponse(status_code=422, content={"detail": detail})


@app.exception_handler(Exception)
async def server_error(request: Request, _: Exception):
    # Same body as Starlette's default; only adds no-store on private feature routes. The error is still logged.
    response = PlainTextResponse("Internal Server Error", status_code=500)
    if _is_private(request.url.path):
        response.headers["Cache-Control"] = "no-store"
    return response


def _request_origin(request: Request) -> str | None:
    origin = request.headers.get("origin")
    if origin:
        return origin

    referer = request.headers.get("referer")
    if referer:
        parts = urlsplit(referer)
        if parts.scheme and parts.netloc:
            return f"{parts.scheme}://{parts.netloc}"

    return None


@app.middleware("http")
async def check_origin(request: Request, call_next):
    """CSRF defence next to SameSite=Lax (research R2): state-changing /api requests must come from the SPA."""
    if (
        request.url.path.startswith("/api")
        and request.method in STATE_CHANGING_METHODS
        and _request_origin(request) != settings.frontend_origin
    ):
        response = JSONResponse(
            status_code=403,
            content={
                "detail": {
                    "code": "origin_not_allowed",
                    "message": "This request is not allowed from here.",
                }
            },
        )
    else:
        try:
            response = await call_next(request)
        except Exception:
            career = _is_career_path(request.url.path)
            if not (_is_application_path(request.url.path) or career):
                raise
            # Starlette's catch-all handler still re-raises exceptions to Uvicorn. Handle these
            # here so an exception containing private data is not logged verbatim.
            logger.error("career_request_failed" if career else "application_request_failed")
            response = PlainTextResponse("Internal Server Error", status_code=500)

    # Private data: no response on private feature routes may be stored, whatever produced it (007 contract).
    if _is_private(request.url.path):
        response.headers["Cache-Control"] = "no-store"
    return response


app.include_router(
    users_router,
    prefix="/api/users",
    tags=["users"],
)

app.include_router(
    auth_router,
    prefix="/api/auth",
    tags=["auth"],
)


app.include_router(catalog_router, prefix="/api", tags=["catalog"])
app.include_router(skills_router, prefix="/api", tags=["skills"])
app.include_router(vacancies_router, prefix="/api", tags=["vacancies"])
app.include_router(candidates_router, prefix="/api", tags=["candidates"])
app.include_router(profiles_router, prefix="/api", tags=["profiles"])
app.include_router(student_applications_router, prefix="/api", tags=["applications"])
app.include_router(employer_applications_router, prefix="/api", tags=["applications"])
app.include_router(opportunities_router, prefix="/api", tags=["opportunities"])
app.include_router(matching_router, prefix="/api", tags=["matching"])
app.include_router(cv_router, prefix="/api", tags=["cv"])
app.include_router(student_skills_router, prefix="/api", tags=["student skills"])
app.include_router(profile_analysis_router, prefix="/api", tags=["profile analysis"])
app.include_router(career_router, prefix="/api", tags=["career"])


@app.get("/")
async def root():
    return {"message": "Hello World"}
