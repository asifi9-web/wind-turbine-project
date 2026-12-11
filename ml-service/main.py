"""FastAPI entry point:  uvicorn main:app --port 8000"""
import secrets

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.config import API_KEY
from app.routes.api import router

if not API_KEY:
    raise RuntimeError("Set ML_API_KEY (the same value the Node backend uses)")

app = FastAPI(title="Wind Turbine ML Service")


@app.middleware("http")
async def require_key(request: Request, call_next):
    if request.url.path != "/health":
        given = request.headers.get("x-api-key", "")
        if not secrets.compare_digest(given.encode(), API_KEY.encode()):
            return JSONResponse({"detail": "Invalid API key"}, status_code=401)
    return await call_next(request)


@app.exception_handler(ValueError)
async def bad_input(_: Request, exc: ValueError):
    return JSONResponse({"detail": str(exc)}, status_code=400)


@app.get("/health")
def health():
    return {"status": "ok"}


app.include_router(router)
