"""Metrics, plot data and empirical prediction intervals."""
import numpy as np
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

LEVEL = 0.90


def scores(actual, predicted) -> dict:
    return {
        "r2": float(r2_score(actual, predicted)),
        "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
        "mae": float(mean_absolute_error(actual, predicted)),
        "samples": int(len(actual)),
    }


def plot_data(actual, predicted, times, limit: int = 1200) -> dict:
    residual = actual - predicted
    pick = np.unique(np.linspace(0, len(actual) - 1, min(limit, len(actual))).astype(int))
    counts, edges = np.histogram(residual, bins=41, range=_symmetric(residual))
    tail = slice(max(len(actual) - 432, 0), len(actual))  # last 3 days of test targets
    return {
        "scatter": [
            {"actual": round(float(actual[i]), 1), "predicted": round(float(predicted[i]), 1),
             "residual": round(float(residual[i]), 1)}
            for i in pick
        ],
        "errorHistogram": [
            {"error": round(float((a + b) / 2), 1), "count": int(c)}
            for c, a, b in zip(counts, edges[:-1], edges[1:])
        ],
        "series": [
            {"time": str(t)[:16], "actual": round(float(a), 1), "predicted": round(float(p), 1)}
            for t, a, p in zip(times[tail], actual[tail], predicted[tail])
        ],
    }


def _symmetric(residual):
    edge = float(np.percentile(np.abs(residual), 99)) or 1.0
    return (-edge, edge)


def fit_interval(actual, predicted) -> dict:
    """Residual quantiles per predicted-power band, measured on validation data."""
    residual = actual - predicted
    edges = np.unique(np.quantile(predicted, np.linspace(0, 1, 6)))[1:-1]
    band = np.searchsorted(edges, predicted)
    tail = (1 - LEVEL) / 2
    quantiles = []
    for i in range(len(edges) + 1):
        r = residual[band == i]
        r = r if r.size >= 20 else residual
        quantiles.append([float(np.quantile(r, tail)), float(np.quantile(r, 1 - tail))])
    return {"level": LEVEL, "edges": edges.tolist(), "quantiles": quantiles}


def apply_interval(interval: dict, predicted):
    q = np.asarray(interval["quantiles"])
    band = np.searchsorted(interval["edges"], predicted)
    return predicted + q[band, 0], predicted + q[band, 1]


def coverage(interval: dict, actual, predicted) -> float:
    lo, hi = apply_interval(interval, predicted)
    return float(np.mean((actual >= lo) & (actual <= hi)))
