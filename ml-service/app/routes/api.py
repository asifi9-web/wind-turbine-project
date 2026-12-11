"""HTTP interface used by the Express backend."""
from typing import Literal

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field

from app.evaluation import anomalies
from app.models import store
from app.prediction import predict
from app.preprocessing import loader, pipeline
from app.training import baselines, jobs, lstm
from app.visualization import eda, report

router = APIRouter()


class DatasetRef(BaseModel):
    path: str
    mapping: dict | None = None


class PreviewRequest(DatasetRef):
    page: int = Field(1, ge=1)
    size: int = Field(25, ge=1, le=200)
    search: str = ""
    sort: str = ""
    order: Literal["asc", "desc"] = "asc"


class PreprocessRequest(DatasetRef):
    options: dict = {}


class FilterRequest(DatasetRef):
    filters: dict = {}


class AnomalyRequest(DatasetRef):
    options: dict = {}


class BaselineRequest(BaseModel):
    processedId: str
    task: Literal["forecast", "estimation"] = "forecast"
    preset: Literal["history", "weather"] = "history"
    algorithms: list[Literal["linear_regression", "decision_tree", "random_forest", "gradient_boosting"]] = Field(
        default_factory=lambda: list(baselines.ALGORITHMS), min_length=1)
    params: dict = {}


class LstmRequest(BaseModel):
    processedId: str
    preset: Literal["history", "weather"] = "history"
    epochs: int = Field(30, ge=1, le=200)
    batchSize: int = Field(32, ge=8, le=1024)
    patience: int = Field(5, ge=1, le=50)


class PredictRequest(BaseModel):
    modelId: str
    mode: Literal["manual", "range"] = "manual"
    payload: dict = {}


class WindowRequest(BaseModel):
    processedId: str
    end: str


@router.post("/datasets/profile")
def profile(req: DatasetRef):
    return loader.profile(req.path, req.mapping)


@router.post("/datasets/preview")
def preview(req: PreviewRequest):
    return loader.preview(req.path, req.page, req.size, req.search, req.sort, req.order)


@router.post("/preprocess")
def preprocess(req: PreprocessRequest):
    return pipeline.run(req.path, req.mapping or {}, req.options)


@router.get("/preprocess/{processed_id}/download")
def download(processed_id: str):
    data = (pipeline.processed_folder(processed_id) / "clean.csv").read_bytes()
    return Response(data, media_type="text/csv")


@router.post("/analytics/eda")
def analytics(req: FilterRequest):
    return eda.build(req.path, req.mapping or {}, req.filters)


@router.post("/ml/train", status_code=202)
def train_baselines(req: BaselineRequest):
    pipeline.processed_folder(req.processedId)
    return {"jobId": jobs.submit(baselines.train, req.processedId, req.task, req.preset, req.algorithms, req.params)}


@router.post("/lstm/train", status_code=202)
def train_lstm(req: LstmRequest):
    pipeline.processed_folder(req.processedId)
    return {"jobId": jobs.submit(lstm.train, req.processedId, req.preset, req.epochs, req.batchSize, req.patience)}


@router.get("/jobs/{job_id}")
def job(job_id: str, response: Response):
    found = jobs.get(job_id)
    if not found:
        response.status_code = 404
        return {"detail": "Job not found. The ML service may have restarted."}
    return found


@router.get("/models/{model_id}")
def model_meta(model_id: str):
    return store.meta(model_id)


@router.delete("/models/{model_id}")
def model_delete(model_id: str):
    store.delete(model_id)
    return {"deleted": True}


@router.post("/predict")
def make_prediction(req: PredictRequest):
    if req.mode == "range":
        return predict.date_range(req.modelId, req.payload.get("start"), req.payload.get("end"))
    return predict.manual(req.modelId, req.payload)


@router.post("/predict/window")
def window(req: WindowRequest):
    return predict.history_window(req.processedId, req.end)


@router.post("/maintenance")
def maintenance(req: AnomalyRequest):
    return anomalies.detect(req.path, req.mapping or {}, req.options)


@router.post("/reports/pdf")
def pdf(payload: dict):
    return Response(report.build(payload), media_type="application/pdf")
