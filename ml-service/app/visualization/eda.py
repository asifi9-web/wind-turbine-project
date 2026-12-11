"""Aggregations behind the EDA dashboard. All values come from the uploaded dataset."""
import numpy as np
import pandas as pd

from app.preprocessing import loader, pipeline

LABELS = {"active_power": "Active power", "wind_speed": "Wind speed",
          "theoretical_power": "Theoretical power", "wind_direction": "Wind direction",
          "month": "Month", "week": "Week", "day": "Day", "hour": "Hour"}


def apply_filters(df: pd.DataFrame, f: dict) -> pd.DataFrame:
    mask = pd.Series(True, index=df.index)
    if f.get("from"):
        mask &= df["timestamp"] >= pd.Timestamp(f["from"])
    if f.get("to"):
        mask &= df["timestamp"] < pd.Timestamp(f["to"]).normalize() + pd.Timedelta(days=1)
    for key, col in (("ws", "wind_speed"), ("power", "active_power")):
        if f.get(f"{key}Min") not in (None, ""):
            mask &= df[col] >= float(f[f"{key}Min"])
        if f.get(f"{key}Max") not in (None, ""):
            mask &= df[col] <= float(f[f"{key}Max"])
    lo, hi = f.get("wdMin"), f.get("wdMax")
    lo = 0.0 if lo in (None, "") else float(lo)
    hi = 360.0 if hi in (None, "") else float(hi)
    d = df["wind_direction"]
    mask &= d.between(lo, hi) if lo <= hi else (d >= lo) | (d <= hi)  # wraps through north
    return df[mask]


def _r(v, n=2):
    return None if pd.isna(v) else round(float(v), n)


def _hist(series, bins=30):
    values = series.dropna().to_numpy()
    counts, edges = np.histogram(values, bins=bins)
    return [{"bin": _r((a + b) / 2), "count": int(c)} for c, a, b in zip(counts, edges[:-1], edges[1:])]


def _sample(df, n):
    if len(df) <= n:
        return df
    return df.iloc[np.linspace(0, len(df) - 1, n).astype(int)]


def build(path: str, mapping: dict, filters: dict) -> dict:
    full = loader.load(path, mapping)
    df = apply_filters(full, filters)
    if df.empty:
        return {"rows": 0, "totalRows": len(full)}
    df = pipeline.add_time_features(df.copy())

    def group(key):
        g = df.groupby(key)
        return pd.DataFrame({
            "actual": g["active_power"].mean(), "theoretical": g["theoretical_power"].mean(),
            "windSpeed": g["wind_speed"].mean(), "count": g.size(),
            "energyMWh": g["active_power"].sum() / 6000,  # kW over 10 minutes -> MWh
            "theoreticalMWh": g["theoretical_power"].sum() / 6000,
        })

    def records(table, name, fmt=lambda k: k):
        return [{name: fmt(k), **{c: _r(v) for c, v in row.items()}} for k, row in table.iterrows()]

    sector = (((df["wind_direction"] + 11.25) % 360) // 22.5).astype(int)
    names = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split()
    curve = df.groupby((df["wind_speed"] * 2).round() / 2).agg(
        actual=("active_power", "median"), theoretical=("theoretical_power", "median"),
        count=("active_power", "size"))
    corr_cols = loader.NUMERIC + ["month", "week", "day", "hour"]
    corr = df[corr_cols].corr()
    boxes = []
    for col in loader.NUMERIC:
        q1, med, q3 = df[col].quantile([0.25, 0.5, 0.75])
        lo, hi = q1 - 1.5 * (q3 - q1), q3 + 1.5 * (q3 - q1)
        boxes.append({"feature": LABELS[col], "min": _r(df[col].min()), "q1": _r(q1), "median": _r(med),
                      "q3": _r(q3), "max": _r(df[col].max()), "lowerFence": _r(lo), "upperFence": _r(hi),
                      "outliers": int(((df[col] < lo) | (df[col] > hi)).sum())})
    full_days = pd.date_range(full["timestamp"].min().floor("D"), full["timestamp"].max(), freq="D")
    per_day = full.groupby(full["timestamp"].dt.floor("D")).size().reindex(full_days, fill_value=0)
    missing_months = (144 - per_day).clip(lower=0).groupby(per_day.index.strftime("%Y-%m")).sum()

    points = _sample(df, 1500)
    return {
        "rows": len(df), "totalRows": len(full),
        "summary": {
            "avgWindSpeed": _r(df["wind_speed"].mean()), "avgPower": _r(df["active_power"].mean()),
            "maxPower": _r(df["active_power"].max()), "energyMWh": _r(df["active_power"].sum() / 6000),
            "theoreticalMWh": _r(df["theoretical_power"].sum() / 6000),
        },
        "windSpeedHistogram": _hist(df["wind_speed"]),
        "distributions": {LABELS[c]: _hist(df[c]) for c in loader.NUMERIC},
        "daily": records(group(df["timestamp"].dt.strftime("%Y-%m-%d")), "date"),
        "monthly": records(group(df["timestamp"].dt.strftime("%Y-%m")), "month"),
        "hourly": records(group("hour"), "hour"),
        "direction": records(group(sector).reindex(range(16)), "sector", lambda k: names[k]),
        "powerCurve": [{"windSpeed": float(k), "actual": _r(v.actual), "theoretical": _r(v.theoretical),
                        "count": int(v["count"])} for k, v in curve.iterrows()],
        "scatter": [{"windSpeed": _r(r.wind_speed), "actual": _r(r.active_power, 1),
                     "theoretical": _r(r.theoretical_power, 1)} for r in points.itertuples()],
        "correlation": {"labels": [LABELS[c] for c in corr_cols],
                        "matrix": [[_r(v, 3) for v in row] for row in corr.to_numpy()]},
        "boxes": boxes,
        "missing": {
            "columns": [{"column": LABELS.get(c, "Date/Time"), "missing": int(full[c].isna().sum())}
                        for c in ["timestamp"] + loader.NUMERIC],
            "intervalsByMonth": [{"month": k, "missing": int(v)} for k, v in missing_months.items()],
        },
    }
