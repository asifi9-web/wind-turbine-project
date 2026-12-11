"""A single-worker background queue so training does not block HTTP requests."""
import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

log = logging.getLogger("jobs")
_pool = ThreadPoolExecutor(max_workers=1)
_jobs: dict[str, dict] = {}
_lock = threading.Lock()


def submit(fn, *args) -> str:
    job_id = uuid.uuid4().hex
    with _lock:
        _jobs[job_id] = {"id": job_id, "status": "queued", "progress": 0.0, "message": "Waiting", "result": None}

    def update(**changes):
        with _lock:
            _jobs[job_id].update(changes)

    def work():
        update(status="running", message="Preparing data")
        try:
            result = fn(update, *args)
            update(status="completed", progress=1.0, message="Done", result=result)
        except ValueError as exc:
            update(status="failed", message=str(exc))
        except Exception as exc:  # report unexpected failures to the caller
            log.exception("Training job failed")
            update(status="failed", message=f"{type(exc).__name__}: {exc}")

    _pool.submit(work)
    return job_id


def get(job_id: str):
    with _lock:
        job = _jobs.get(job_id)
        return dict(job) if job else None
