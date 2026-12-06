import asyncio
import sys

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.concurrency import asynccontextmanager
from fastapi.responses import JSONResponse, PlainTextResponse

from src.auth.router import router as auth_router
from src.catalog.router import router as catalog_router
from src.config import settings
from src.cv.router import router as cv_router
from src.matching.reasons import ReasonService
from src.matching.router import router as matching_router
from src.opportunities.router import router as opportunities_router
from src.profiles.router import router as profiles_router
from src.database import async_engine
from src.skills.router import router as skills_router
from src.student_skills.analysis import AnalysisService
from src.student_skills.router import router as student_skills_router
from src.users.router import router as users_router
from src.vacancies.router import router as vacancies_router

STATE_CHANGING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
STUDENT_SKILLS_BASE = "/api/student/skills"


@asynccontextmanager
async def lifespan(application: FastAPI):
    try:
        yield
    finally:
        # Background workers use the engine: cancel and await them before disposing it.
        await application.state.skill_analysis.shutdown()
        await application.state.match_reasons.shutdown()
        await async_engine.dispose()


app = FastAPI(lifespan=lifespan)
# Created at import so that clients which skip the lifespan (tests) also have it.
app.state.skill_analysis = AnalysisService()
app.state.match_reasons = ReasonService()


def _is_student_skills(path: str) -> bool:
    return path == STUDENT_SKILLS_BASE or path.startswith(STUDENT_SKILLS_BASE + "/")


@app.exception_handler(Exception)
async def server_error(request: Request, _: Exception):
    # Same body as Starlette's default; only adds no-store under the skills base. The error is still logged.
    response = PlainTextResponse("Internal Server Error", status_code=500)
    if _is_student_skills(request.url.path):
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
        response = await call_next(request)

    # Private data: no response under the skills base may be stored, whatever produced it (007 contract).
    if _is_student_skills(request.url.path):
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
app.include_router(profiles_router, prefix="/api", tags=["profiles"])
app.include_router(opportunities_router, prefix="/api", tags=["opportunities"])
app.include_router(matching_router, prefix="/api", tags=["matching"])
app.include_router(cv_router, prefix="/api", tags=["cv"])
app.include_router(student_skills_router, prefix="/api", tags=["student skills"])


@app.get("/")
async def root():
    return {"message": "Hello World"}
