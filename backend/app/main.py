import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.db.database import engine
from sqlalchemy import text
from app.api import health, auth
from app.api.v1 import courses, course_materials, assistant, assignments, dashboard, semesters, planner, grading, conversations, calendar_events


app = FastAPI(
    title="Dueboard API",
    version = "0.1.0"
)

origins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://macbook:3000",
    "http://lenovo:3000",
    "http://192.168.1.143:3000",
    # Dockerized prod frontend, reached bareword over Tailscale MagicDNS
    # (no port, since a browser typing a bare hostname sends that exact
    # string as Origin - the .ts.net regex below doesn't match this).
    "http://dueboard",
]

# Extra comma-separated origins for local dev only; set by scripts/dev-up.sh, never in prod.
origins += [o.strip() for o in os.getenv("DEV_CORS_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins= origins,
    allow_origin_regex=r"https?://.*\.ts\.net(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)

app.include_router(health.router)
app.include_router(auth.router, prefix="/api/v1")
app.include_router(courses.router, prefix="/api/v1")
app.include_router(semesters.router, prefix="/api/v1")
app.include_router(course_materials.router, prefix="/api/v1")
app.include_router(assistant.router, prefix="/api/v1")
app.include_router(conversations.router, prefix="/api/v1")
app.include_router(assignments.router, prefix="/api/v1")
app.include_router(assignments.all_assignments_router, prefix="/api/v1")
app.include_router(dashboard.router, prefix="/api/v1")
app.include_router(planner.router, prefix="/api/v1")
app.include_router(grading.router, prefix="/api/v1")
app.include_router(grading.grade_router, prefix="/api/v1")
app.include_router(calendar_events.router, prefix="/api/v1")


@app.get("/health/database")
def database_health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return {
            "database": "connected"
        }
    
    except Exception as e:
        return {
            "database": "disconnected",
            "error": str(e)
        }