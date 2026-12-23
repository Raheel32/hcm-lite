from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

import app.models  # noqa: F401
from app.config import Settings
from app.config import settings as app_settings
from app.core.headers import SecurityHeadersMiddleware
from app.database import Base, SessionLocal, engine, get_db
from app.routes import (
    ai, attendance, audit, auth, comms, corrections, dashboard, documents, employees, insights, leave, mfa, pay_extras, payroll, settings, setup, users,
)
from app.routes.leave_config import holidays_router, leave_types_router
from app.routes.org import departments_router, designations_router
from app.services import email_service, photo_service, setup_service

ROUTERS = [
    setup.router, auth.router, mfa.router, settings.router, departments_router, designations_router,
    leave_types_router, holidays_router, users.router, documents.router, employees.router, attendance.router, corrections.router,
    leave.router, payroll.router, pay_extras.router, audit.router, comms.notifications_router, comms.announcements_router,
    dashboard.router, insights.router, ai.router,
]

health_router = APIRouter()


@health_router.get("/health")
def health_check():
    return {"status": "ok"}


@health_router.get("/health/db")
def health_db(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"database": "connected"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Runs once when the server starts (not when the file is imported)
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        setup_service.check_startup_safety(db)  # production must not start open to a first-come Admin takeover
        photo_service.delete_old(db)
        db.commit()
    email_service.start_sending()  # anything that was still waiting when the server went to sleep
    yield


def create_app(cfg: Settings = app_settings) -> FastAPI:
    docs = {} if cfg.docs_enabled else {"docs_url": None, "redoc_url": None, "openapi_url": None}
    api = FastAPI(title="HCM Lite API", lifespan=lifespan, **docs)
    for router in [*ROUTERS, health_router]:
        api.include_router(router)

    if cfg.cors_origins:
        api.add_middleware(
            CORSMiddleware,
            allow_origins=cfg.cors_origins,
            allow_credentials=False,  # login tokens travel in a header, so cookies are never needed
            allow_methods=["GET", "POST", "PUT", "DELETE"],
            allow_headers=["Authorization", "Content-Type", "X-Setup-Token"],
            expose_headers=["Content-Disposition", "Retry-After"],
            max_age=600,
        )
    # Added last, so it is the outermost layer and covers CORS answers too
    api.add_middleware(SecurityHeadersMiddleware, https_only=cfg.APP_ENV == "production")
    return api


app = create_app()
