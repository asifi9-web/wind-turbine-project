"""Anomaly screening in three clearly separated categories.

confirmed   : a fact readable straight from the record (negative output, or no output
              while the theoretical curve expects substantial power)
statistical : far from the turbine's own typical output at that wind speed
indicator   : sustained or trending underperformance that may deserve inspection

The data has no fault labels or component sensors, so no cause is ever claimed.
"""
import numpy as np
import pandas as pd

from app.preprocessing import loader

MESSAGES = {
    "negative_power": "Negative output: the turbine was drawing power",
    "no_output": "No output although the power curve expects generation",
    "statistical_low": "Output unusually low for this wind speed",
    "statistical_high": "Output unusually high for this wind speed",
    "sustained_underperformance": "Sustained output below the power curve",
}


def detect(path: str, mapping: dict, options: dict) -> dict:
    z_limit = float(options.get("zThreshold") or 3.5)
    ratio_limit = float(options.get("ratioThreshold") or 0.7)
    min_run = int(options.get("minDuration") or 6)
    if not (1 <= z_limit <= 20 and 0.05 <= ratio_limit <= 0.99 and 2 <= min_run <= 1000):
        raise ValueError("Thresholds are out of range")

    df = loader.load(path, mapping).dropna(subset=loader.NUMERIC).reset_index(drop=True)
    rated = float(df["theoretical_power"].max()) or 1.0
    expected = df["theoretical_power"] >= 0.05 * rated

    # The turbine's own typical output per 0.5 m/s, using robust statistics.
    band = (df["wind_speed"] * 2).round() / 2
    median = df.groupby(band)["active_power"].transform("median")
    mad = (df["active_power"] - median).abs().groupby(band).transform("median") * 1.4826
    z = (df["active_power"] - median) / np.maximum(mad, 0.02 * rated)

    negative = df["active_power"] < 0
    stopped = expected & (df["active_power"] <= 0) & ~negative
    low = (z <= -z_limit) & ~negative & ~stopped
    high = z >= z_limit

    under = expected & (df["active_power"] < ratio_limit * df["theoretical_power"])
    gap = df["timestamp"].diff().dt.total_seconds().ne(600)
    run_id = (under.ne(under.shift()) | gap).cumsum()
    episodes = []
    for _, part in df[under].groupby(run_id[under]):
        if len(part) < min_run:
            continue
        lost = float((part["theoretical_power"] - part["active_power"]).sum() / 6000)
        episodes.append({
            "start": part["timestamp"].iloc[0].isoformat(), "end": part["timestamp"].iloc[-1].isoformat(),
            "hours": round(len(part) / 6, 1), "lostMWh": round(lost, 2),
            "performance": round(float(part["active_power"].sum() / part["theoretical_power"].sum()), 3),
            "meanWindSpeed": round(float(part["wind_speed"].mean()), 2),
        })
    episodes.sort(key=lambda e: e["lostMWh"], reverse=True)

    events = []
    for kind, category, mask in (
        ("negative_power", "confirmed", negative), ("no_output", "confirmed", stopped),
        ("statistical_low", "statistical", low), ("statistical_high", "statistical", high),
    ):
        part = df[mask]
        events += [{
            "time": r.timestamp.isoformat(), "type": kind, "category": category,
            "message": MESSAGES[kind], "windSpeed": round(float(r.wind_speed), 2),
            "actual": round(float(r.active_power), 1), "theoretical": round(float(r.theoretical_power), 1),
            "zScore": round(float(z.loc[r.Index]), 2),
        } for r in part.itertuples()]
    events.sort(key=lambda e: e["time"], reverse=True)

    month = df["timestamp"].dt.strftime("%Y-%m")
    producing = df[expected].groupby(month[expected])
    monthly = [{"month": k, "performance": round(float(g["active_power"].sum() / g["theoretical_power"].sum()), 3),
                "lostMWh": round(float((g["theoretical_power"] - g["active_power"]).clip(lower=0).sum() / 6000), 1)}
               for k, g in producing]

    counts = {"confirmed": int((negative | stopped).sum()), "statistical": int((low | high).sum()),
              "indicator": len(episodes)}
    sample = df.iloc[np.linspace(0, len(df) - 1, min(1500, len(df))).astype(int)]
    flagged = negative | stopped | low | high
    return {
        "records": len(df), "counts": counts,
        "typeCounts": {"negative_power": int(negative.sum()), "no_output": int(stopped.sum()),
                       "statistical_low": int(low.sum()), "statistical_high": int(high.sum())},
        "events": events, "episodes": episodes, "monthly": monthly,
        "scatter": [{"windSpeed": round(float(r.wind_speed), 2), "actual": round(float(r.active_power), 1),
                     "flagged": bool(flagged.loc[r.Index])} for r in sample.itertuples()],
        "insights": _insights(df, expected, monthly, episodes, stopped),
        "settings": {"zThreshold": z_limit, "ratioThreshold": ratio_limit, "minDuration": min_run},
    }


def _insights(df, expected, monthly, episodes, stopped) -> list:
    out = []
    prod = df[expected]
    if prod.empty:
        return [{"level": "info", "title": "No producing wind", "detail": "The curve expects no substantial output."}]
    overall = prod["active_power"].sum() / prod["theoretical_power"].sum()
    lost = (prod["theoretical_power"] - prod["active_power"]).clip(lower=0).sum() / 6000
    out.append({"level": "info", "title": "Overall performance against the curve",
                "detail": f"Output was {overall:.1%} of theoretical while the curve expected generation. "
                          f"The shortfall is about {lost:,.0f} MWh."})
    if stopped.sum():
        out.append({"level": "warning", "title": "Time without output in usable wind",
                    "detail": f"{stopped.sum() / 6:,.0f} hours had no output. Curtailment, planned maintenance, "
                              "grid limits or a fault would all look like this; check the site logs."})
    if len(monthly) >= 3:
        worst = min(monthly, key=lambda m: m["performance"])
        out.append({"level": "warning" if worst["performance"] < 0.85 * overall else "info",
                    "title": f"Weakest month: {worst['month']}",
                    "detail": f"Performance was {worst['performance']:.1%} against {overall:.1%} overall."})
        recent = np.mean([m["performance"] for m in monthly[-3:]])
        earlier = np.mean([m["performance"] for m in monthly[:-3]] or [recent])
        if recent < earlier - 0.05:
            out.append({"level": "warning", "title": "Possible performance degradation",
                        "detail": f"The last three months averaged {recent:.1%} against {earlier:.1%} before. "
                                  "Season and curtailment can cause this too, so treat it as a prompt to inspect."})
        else:
            out.append({"level": "info", "title": "No downward trend detected",
                        "detail": f"The last three months averaged {recent:.1%} against {earlier:.1%} before."})
    if episodes:
        e = episodes[0]
        out.append({"level": "warning", "title": "Largest underperformance episode",
                    "detail": f"{e['hours']} hours starting {e['start'][:16].replace('T', ' ')}, "
                              f"about {e['lostMWh']} MWh below the curve."})
    return out
