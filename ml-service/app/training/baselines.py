"""Scikit-learn baseline regressors for two tasks.

forecast   : the next 10-minute power from the previous 10 steps (comparable with the LSTM)
estimation : power at the same instant from current wind conditions and calendar features
"""
import joblib
import numpy as np
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.preprocessing import MinMaxScaler
from sklearn.tree import DecisionTreeRegressor

from app.evaluation import metrics
from app.models import store
from app.preprocessing import pipeline

ALGORITHMS = {
    "linear_regression": ("Linear Regression", LinearRegression, {}),
    "decision_tree": ("Decision Tree", DecisionTreeRegressor,
                      {"max_depth": 10, "min_samples_leaf": 20, "random_state": 42}),
    "random_forest": ("Random Forest", RandomForestRegressor,
                      {"n_estimators": 120, "max_depth": 14, "min_samples_leaf": 10,
                       "random_state": 42, "n_jobs": -1}),
    "gradient_boosting": ("Gradient Boosting", GradientBoostingRegressor,
                          {"n_estimators": 150, "max_depth": 3, "learning_rate": 0.08, "random_state": 42}),
}
TUNABLE = {"max_depth": (1, 40), "n_estimators": (10, 500), "min_samples_leaf": (1, 500),
           "learning_rate": (0.001, 1.0)}


def _params(key: str, overrides: dict) -> dict:
    params = dict(ALGORITHMS[key][2])
    for name, value in (overrides or {}).items():
        if name in params and name in TUNABLE:
            lo, hi = TUNABLE[name]
            if not lo <= float(value) <= hi:
                raise ValueError(f"{name} must be between {lo} and {hi}")
            params[name] = type(params[name])(value)
    return params


def dataset_for(df, task: str, preset: str):
    """Return {split: (X, y, times, last_power)} with unscaled X."""
    out = {}
    for split in ("train", "validation", "test"):
        part = df[df["split"] == split].reset_index(drop=True)
        if task == "forecast":
            out[split] = pipeline.windows(part, pipeline.PRESETS[preset])
        else:
            out[split] = (part[pipeline.ESTIMATION_FEATURES].to_numpy(float),
                          part["active_power"].to_numpy(), part["timestamp"].to_numpy(), None)
    return out


def train(update, processed_id: str, task: str, preset: str, algorithms: list, params: dict) -> dict:
    df = pipeline.load_processed(processed_id)
    data = dataset_for(df, task, preset)
    features = pipeline.PRESETS[preset] if task == "forecast" else pipeline.ESTIMATION_FEATURES
    width = len(features)

    scaler = MinMaxScaler().fit(data["train"][0].reshape(-1, width))
    flat = {s: scaler.transform(d[0].reshape(-1, width)).reshape(len(d[1]), -1) for s, d in data.items()}

    results = []
    for i, key in enumerate(algorithms):
        label, cls, _ = ALGORITHMS[key]
        update(message=f"Training {label}", progress=i / len(algorithms))
        used = _params(key, params.get(key))
        model = cls(**used).fit(flat["train"], data["train"][1])
        pred_val = model.predict(flat["validation"])
        pred_test = model.predict(flat["test"])
        interval = metrics.fit_interval(data["validation"][1], pred_val)

        model_id, folder = store.new_model_dir()
        joblib.dump(model, folder / "model.joblib", compress=3)
        joblib.dump({"x": scaler}, folder / "scalers.joblib")
        y_test, times = data["test"][1], data["test"][2]
        importances = getattr(model, "feature_importances_", None)
        if importances is not None:
            importances = importances.reshape(-1, width).sum(axis=0)
        results.append(store.save_meta(folder, {
            "modelId": model_id, "kind": "baseline", "algorithm": key, "name": label,
            "task": task, "preset": preset if task == "forecast" else None,
            "features": features, "params": {k: v for k, v in used.items() if k != "n_jobs"},
            "processedId": processed_id, "trainSamples": int(len(data["train"][1])),
            "metrics": metrics.scores(y_test, pred_test),
            "validationMetrics": metrics.scores(data["validation"][1], pred_val),
            "interval": interval, "intervalCoverage": metrics.coverage(interval, y_test, pred_test),
            "featureImportance": None if importances is None else
                [{"feature": f, "importance": float(v)} for f, v in zip(features, importances)],
            "plots": metrics.plot_data(y_test, pred_test, times),
        }))

    persistence = None
    if task == "forecast":
        persistence = metrics.scores(data["test"][1], np.asarray(data["test"][3]))
    return {"models": results, "persistence": persistence}
