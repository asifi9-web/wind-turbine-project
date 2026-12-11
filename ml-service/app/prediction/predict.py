"""Predictions from saved models. Nothing here is synthesised: every number is model output."""
import numpy as np
import pandas as pd

from app.config import STEP_SECONDS, WINDOW
from app.evaluation import metrics
from app.models import store
from app.preprocessing import pipeline


def _run(model_id: str, raw: np.ndarray):
    """raw is (n, 10, f) for forecast models or (n, f) for estimation models, unscaled."""
    model, scalers, info = store.load(model_id)
    width = len(info["features"])
    scaled = scalers["x"].transform(raw.reshape(-1, width))
    if info["kind"] == "lstm":
        out = model.predict(scaled.reshape(raw.shape).astype("float32"), batch_size=1024, verbose=0)
        pred = scalers["y"].inverse_transform(out).ravel()
    else:
        pred = model.predict(scaled.reshape(len(raw), -1))
    lo, hi = metrics.apply_interval(info["interval"], pred)
    return pred, lo, hi, info


def _point(time, pred, lo, hi, actual=None):
    return {"time": None if time is None else pd.Timestamp(time).isoformat(),
            "predicted": round(float(pred), 2), "lower": round(float(lo), 2), "upper": round(float(hi), 2),
            "actual": None if actual is None else round(float(actual), 2)}


def _curve_lookup(processed_id: str, wind_speed: float) -> float:
    """Theoretical power for a wind speed, read from the dataset's own curve."""
    df = pipeline.load_processed(processed_id)
    train = df[df["split"] != "test"]
    curve = train.groupby((train["wind_speed"] * 4).round() / 4)["theoretical_power"].median()
    return float(np.interp(wind_speed, curve.index.to_numpy(), curve.to_numpy()))


def manual(model_id: str, payload: dict) -> dict:
    info = store.meta(model_id)
    derived = []
    if info["task"] == "estimation":
        when = pd.Timestamp(payload.get("timestamp") or pd.Timestamp.now()).tz_localize(None)
        row = {"wind_speed": payload.get("windSpeed"), "wind_direction": payload.get("windDirection"),
               "theoretical_power": payload.get("theoreticalPower")}
        _check(row, ["wind_speed", "wind_direction"])
        if row["theoretical_power"] is None:
            row["theoretical_power"] = _curve_lookup(info["processedId"], float(row["wind_speed"]))
            derived.append(f"Theoretical power {row['theoretical_power']:.0f} kW read from the dataset's power curve")
        _check(row, ["theoretical_power"])
        row.update(month=when.month, week=when.isocalendar().week, day=when.day, hour=when.hour)
        raw = np.array([[float(row[f]) for f in info["features"]]])
        target = when
    else:
        sequence = payload.get("sequence") or []
        if len(sequence) != WINDOW:
            raise ValueError(f"The historical sequence needs exactly {WINDOW} rows")
        for row in sequence:
            _check(row, info["features"])
        times = [row.get("timestamp") for row in sequence]
        target = None
        if all(times):
            stamps = pd.to_datetime(times)
            if not (np.diff(stamps.to_numpy()).astype("timedelta64[s]").astype(int) == STEP_SECONDS).all():
                raise ValueError("Sequence timestamps must be consecutive 10-minute steps")
            target = stamps[-1] + pd.Timedelta(seconds=STEP_SECONDS)
        raw = np.array([[[float(row[f]) for f in info["features"]] for row in sequence]])
    pred, lo, hi, info = _run(model_id, raw)
    actual = _actual_at(info["processedId"], target) if payload.get("useActual", False) else None
    return {"points": [_point(target, pred[0], lo[0], hi[0], actual)], "notes": derived,
            "level": info["interval"]["level"]}


def _check(row: dict, fields: list) -> None:
    limits = {"wind_speed": (0, 60), "wind_direction": (0, 360),
              "active_power": (-100, 100000), "theoretical_power": (0, 100000)}
    for f in fields:
        try:
            value = float(row[f])
        except (KeyError, TypeError, ValueError):
            raise ValueError(f"A number is required for {f.replace('_', ' ')}") from None
        lo, hi = limits[f]
        if not lo <= value <= hi:
            raise ValueError(f"{f.replace('_', ' ')} must be between {lo} and {hi}")


def _actual_at(processed_id, target):
    if target is None:
        return None
    df = pipeline.load_processed(processed_id)
    match = df.loc[df["timestamp"] == target, "active_power"]
    return None if match.empty else float(match.iloc[0])


def date_range(model_id: str, start: str, end: str) -> dict:
    """Predict every eligible timestamp in a range of the preprocessed data."""
    info = store.meta(model_id)
    df = pipeline.load_processed(info["processedId"])
    start, end = pd.Timestamp(start), pd.Timestamp(end)
    if end < start:
        raise ValueError("The end of the range is before the start")
    if end - start > pd.Timedelta(days=31):
        raise ValueError("Choose a range of 31 days or less")
    if info["task"] == "estimation":
        part = df[df["timestamp"].between(start, end)]
        raw, actual, times = part[info["features"]].to_numpy(float), part["active_power"].to_numpy(), part["timestamp"].to_numpy()
    else:
        lead = df[df["timestamp"].between(start - pd.Timedelta(seconds=STEP_SECONDS * WINDOW), end)]
        raw, actual, times, _ = pipeline.windows(lead.reset_index(drop=True), info["features"])
        keep = times >= np.datetime64(start)
        raw, actual, times = raw[keep], actual[keep], times[keep]
    if len(actual) == 0:
        raise ValueError("No records with enough history in that range")
    pred, lo, hi, info = _run(model_id, raw)
    test_start = df.loc[df["split"] == "test", "timestamp"].iloc[0]
    notes = []
    if times[0] < np.datetime64(test_start):
        notes.append(f"Records before {test_start:%d %b %Y %H:%M} were seen in training or validation, "
                     "so their errors look better than on new data.")
    return {"points": [_point(t, p, a, b, y) for t, p, a, b, y in zip(times, pred, lo, hi, actual)],
            "metrics": metrics.scores(actual, pred) if len(actual) > 1 else None,
            "notes": notes, "level": info["interval"]["level"]}


def history_window(processed_id: str, end: str) -> dict:
    """The 10 real records ending at (or just before) a time, to prefill the form."""
    df = pipeline.load_processed(processed_id)
    ends = np.flatnonzero(df["timestamp"] <= pd.Timestamp(end))
    seconds = df["timestamp"].to_numpy().astype("datetime64[s]").astype(np.int64)
    for i in ends[::-1][:5000]:
        if i >= WINDOW - 1 and (np.diff(seconds[i - WINDOW + 1 : i + 1]) == STEP_SECONDS).all():
            part = df.iloc[i - WINDOW + 1 : i + 1]
            cols = ["active_power", "wind_speed", "wind_direction", "theoretical_power"]
            return {"sequence": [{"timestamp": r.timestamp.isoformat(),
                                  **{c: round(float(getattr(r, c)), 3) for c in cols}}
                                 for r in part.itertuples()]}
    raise ValueError("No 10 consecutive records end before that time")
