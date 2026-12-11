"""ML tests. Uses SCADA_CSV if set (the real file); otherwise a small generated fixture."""
import os
import shutil
import tempfile
from pathlib import Path

os.environ["STORAGE_DIR"] = tempfile.mkdtemp()
os.environ["ML_API_KEY"] = "test-key"

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.config import UPLOAD_DIR
from app.evaluation import anomalies
from app.models import store
from app.prediction import predict
from app.preprocessing import loader, pipeline
from app.training import baselines, lstm
from main import app

MAPPING = dict(loader.FIELDS)


@pytest.fixture(scope="module")
def csv_path():
    path = UPLOAD_DIR / "data.csv"
    source = os.getenv("SCADA_CSV")
    if source:
        shutil.copy(source, path)
    else:  # test fixture only; never used by the application
        rng = np.random.default_rng(0)
        times = pd.date_range("2018-01-01", periods=3000, freq="10min")
        ws = np.clip(8 + np.cumsum(rng.normal(0, 0.3, 3000)) % 8 - 4, 0, 25)
        theory = np.clip((ws - 3) ** 3 * 5, 0, 3600)
        power = theory * rng.uniform(0.8, 1.0, 3000)
        power[::97] = -5
        pd.DataFrame(dict(zip(MAPPING.values(), [times.strftime("%d %m %Y %H:%M"), power, ws, theory,
                                                 rng.uniform(0, 360, 3000)]))).to_csv(path, index=False)
    return str(path)


@pytest.fixture(scope="module")
def prepared(csv_path):
    return pipeline.run(csv_path, MAPPING, {})


def noop(**_):
    pass


def test_mapping_suggestion():
    assert loader.suggest_mapping(list(MAPPING.values())) == MAPPING


def test_bad_mapping_rejected(csv_path):
    with pytest.raises(ValueError):
        loader.load(csv_path, {**MAPPING, "wind_speed": "nope"})


def test_path_outside_uploads_rejected():
    with pytest.raises(ValueError):
        loader.read_csv(__file__)


def test_replacement_uses_training_rows_only(csv_path, prepared):
    raw = loader.load(csv_path, MAPPING)
    train_rows = prepared["splits"]["train"]["rows"] + prepared["splits"]["validation"]["rows"]
    assert prepared["trainingMeanPower"] == pytest.approx(raw["active_power"].iloc[:train_rows].mean(), abs=0.01)


def test_splits_are_chronological(prepared):
    df = pipeline.load_processed(prepared["processedId"])
    assert df["timestamp"].is_monotonic_increasing
    ends = df.groupby("split")["timestamp"].agg(["min", "max"])
    assert ends.loc["train", "max"] < ends.loc["validation", "min"]
    assert ends.loc["validation", "max"] < ends.loc["test", "min"]


def test_scaler_fitted_on_training_only(prepared):
    df = pipeline.load_processed(prepared["processedId"])
    train = df[df["split"] == "train"]
    assert prepared["scaling"]["wind_speed"]["max"] == pytest.approx(train["wind_speed"].max())


def test_windows_skip_gaps():
    times = list(pd.date_range("2018-01-01", periods=15, freq="10min"))
    times += list(pd.date_range("2018-01-02", periods=11, freq="10min"))
    df = pd.DataFrame({"timestamp": times, "active_power": np.arange(26.0)})
    X, y, _, last = pipeline.windows(df, ["active_power"])
    assert X.shape == (6, 10, 1)  # 5 from the first run, 1 from the second
    assert list(y) == [10, 11, 12, 13, 14, 25]
    assert (y - last == 1).all()


def test_parameter_count():
    assert lstm.build_model(3).count_params() == 32301


def test_baseline_save_load_predict(prepared):
    pid = prepared["processedId"]
    result = baselines.train(noop, pid, "forecast", "history", ["linear_regression", "decision_tree"], {})
    info = result["models"][0]
    window = predict.history_window(pid, "2018-12-31T23:50:00")["sequence"]
    first = predict.manual(info["modelId"], {"sequence": window})["points"][0]
    store.load.cache_clear()
    again = predict.manual(info["modelId"], {"sequence": window})["points"][0]
    assert first["predicted"] == again["predicted"]
    assert first["lower"] <= first["upper"]


def test_lstm_save_load_predict(prepared):
    info = lstm.train(noop, prepared["processedId"], "history", 2, 64, 2)
    assert info["trainableParameters"] == 32301 and len(info["history"]) == 2
    df = pipeline.load_processed(prepared["processedId"])
    test = df[df["split"] == "test"]
    day = test["timestamp"].iloc[200].normalize()
    out = predict.date_range(info["modelId"], day.isoformat(), (day + pd.Timedelta(hours=12)).isoformat())
    assert out["points"] and out["metrics"]["rmse"] >= 0


def test_anomaly_categories(csv_path):
    result = anomalies.detect(csv_path, MAPPING, {})
    assert result["typeCounts"]["negative_power"] == int((loader.load(csv_path, MAPPING)["active_power"] < 0).sum())
    assert set(result["counts"]) == {"confirmed", "statistical", "indicator"}


def test_api_requires_key(csv_path):
    client = TestClient(app)
    assert client.post("/datasets/profile", json={"path": csv_path}).status_code == 401
    good = client.post("/datasets/profile", json={"path": csv_path}, headers={"x-api-key": "test-key"})
    assert good.status_code == 200 and good.json()["valid"]
