import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.app.api.auth import router as auth_router
from backend.app.api.candidate import router as candidate_router
from backend.app.api.coding import router as coding_router
from backend.app.api.interviews import router as interviews_router
from backend.app.api.invitations import router as invitations_router
from backend.app.api.questions import router as questions_router
from backend.app.api.results import router as results_router
from backend.app.core.config import settings
from backend.app.db.database import SessionLocal
from backend.app.services.problem_bank import seed_problem_bank

log = logging.getLogger("interviewiq")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Make sure the built-in coding problems exist (needs the latest migration).
    try:
        with SessionLocal() as db:
            added = seed_problem_bank(db)
            if added:
                log.warning("Seeded %s built-in coding problems.", added)
    except Exception as e:  # noqa: BLE001
        log.warning("Could not seed coding problems (did you run `alembic upgrade head`?): %s", e)
    yield


app = FastAPI(
    title=settings.app_name,
    description="Backend for the InterviewIQ AI Interviewer",
    version=settings.app_version,
    lifespan=lifespan,
)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
if origins:
    app.add_middleware(
        CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"],
    )

api = APIRouter(prefix="/api")


@api.get("/health")
def health_check():
    return {
        "status": "healthy",
        "message": "InterviewIQ backend is running!",
        "environment": settings.environment,
    }


for r in (auth_router, interviews_router, questions_router, invitations_router,
          candidate_router, results_router, coding_router):
    api.include_router(r)
app.include_router(api)

# ---- Serve the built web app (web/dist) from the same server ---------------
DIST = Path(__file__).resolve().parents[2] / "web" / "dist"

if (DIST / "index.html").exists():
    if (DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api":
            raise HTTPException(404)
        target = (DIST / full_path).resolve()
        if full_path and target.is_file() and DIST.resolve() in target.parents:
            return FileResponse(target)
        return FileResponse(DIST / "index.html")
