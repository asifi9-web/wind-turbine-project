"""CSV loading, column mapping and dataset profiling."""
import re
from pathlib import Path

import numpy as np
import pandas as pd

from app.config import STEP_SECONDS, UPLOAD_DIR

FIELDS = {
    "timestamp": "Date/Time",
    "active_power": "LV ActivePower (kW)",
    "wind_speed": "Wind Speed (m/s)",
    "theoretical_power": "Theoretical_Power_Curve (KWh)",
    "wind_direction": "Wind Direction (°)",
}
NUMERIC = [f for f in FIELDS if f != "timestamp"]


def safe_path(path: str) -> Path:
    """Only files inside the shared upload directory may be read."""
    p = Path(path).resolve()
    if not p.is_relative_to(UPLOAD_DIR) or not p.is_file():
        raise ValueError("Dataset file not found in the upload directory")
    return p


def read_csv(path: str) -> pd.DataFrame:
    p = safe_path(path)
    try:
        df = pd.read_csv(p, encoding="utf-8-sig")
    except UnicodeDecodeError:
        df = pd.read_csv(p, encoding="latin-1")
    except (pd.errors.ParserError, pd.errors.EmptyDataError) as exc:
        raise ValueError(f"Not a readable CSV file: {exc}") from exc
    if df.empty:
        raise ValueError("The CSV file has no data rows")
    return df


def suggest_mapping(columns) -> dict:
    """Guess which file column holds each field. The user can override the guess."""
    norm = {c: re.sub(r"[^a-z]", "", c.lower()) for c in columns}
    rules = {
        "timestamp": lambda n: "date" in n or "time" in n,
        "theoretical_power": lambda n: "theoretical" in n,
        "active_power": lambda n: "activepower" in n or n in ("power", "powerkw"),
        "wind_speed": lambda n: "windspeed" in n,
        "wind_direction": lambda n: "winddirection" in n or "winddir" in n,
    }
    out = {}
    for field, match in rules.items():
        out[field] = next((c for c, n in norm.items() if match(n) and c not in out.values()), None)
    return out


def check_mapping(df: pd.DataFrame, mapping: dict) -> None:
    missing = [FIELDS[f] for f in FIELDS if not mapping.get(f)]
    if missing:
        raise ValueError("Map a column to each required field. Missing: " + ", ".join(missing))
    absent = [c for c in mapping.values() if c not in df.columns]
    if absent:
        raise ValueError("Mapped columns are not in the file: " + ", ".join(absent))
    if len({mapping[f] for f in FIELDS}) != len(FIELDS):
        raise ValueError("Each field must use a different column")


def parse_times(series: pd.Series) -> pd.Series:
    for fmt in ("%d %m %Y %H:%M", "ISO8601", "%d-%m-%Y %H:%M", "%d/%m/%Y %H:%M"):
        parsed = pd.to_datetime(series, format=fmt, errors="coerce")
        if parsed.notna().mean() > 0.95:
            return parsed
    return pd.to_datetime(series, format="mixed", dayfirst=True, errors="coerce")


def canonical(df: pd.DataFrame, mapping: dict) -> pd.DataFrame:
    """Rename to canonical field names and coerce types. Does not clean."""
    check_mapping(df, mapping)
    out = pd.DataFrame({"timestamp": parse_times(df[mapping["timestamp"]])})
    for f in NUMERIC:
        out[f] = pd.to_numeric(df[mapping[f]], errors="coerce")
    if out["timestamp"].notna().sum() == 0:
        raise ValueError("The Date/Time column could not be parsed")
    return out


def load(path: str, mapping: dict) -> pd.DataFrame:
    df = canonical(read_csv(path), mapping)
    return df.dropna(subset=["timestamp"]).sort_values("timestamp", kind="stable").reset_index(drop=True)


def profile(path: str, mapping: dict | None) -> dict:
    df = read_csv(path)
    columns = list(df.columns)
    mapping = mapping or suggest_mapping(columns)
    numeric = df.select_dtypes(include=np.number)
    stats = numeric.describe().T if not numeric.empty else pd.DataFrame()
    result = {
        "records": len(df),
        "features": len(columns),
        "columns": columns,
        "dtypes": {c: str(t) for c, t in df.dtypes.items()},
        "missing": {c: int(v) for c, v in df.isna().sum().items()},
        "duplicates": int(df.duplicated().sum()),
        "statistics": [
            {"column": c, **{k: _num(v) for k, v in row.items()}} for c, row in stats.iterrows()
        ],
        "mapping": mapping,
        "valid": True,
        "problems": [],
    }
    try:
        c = canonical(df, mapping)
        times = c["timestamp"].dropna().drop_duplicates().sort_values()
        expected = int((times.iloc[-1] - times.iloc[0]).total_seconds() // STEP_SECONDS) + 1
        result.update(
            start=times.iloc[0].isoformat(),
            end=times.iloc[-1].isoformat(),
            invalidTimestamps=int(c["timestamp"].isna().sum()),
            duplicateTimestamps=int(c["timestamp"].dropna().duplicated().sum()),
            missingIntervals=max(expected - len(times), 0),
            negativePower=int((c["active_power"] < 0).sum()),
            nonNumeric={f: int(c[f].isna().sum() - df[mapping[f]].isna().sum()) for f in NUMERIC},
        )
    except ValueError as exc:
        result.update(valid=False, problems=[str(exc)])
    return result


def preview(path: str, page: int, size: int, search: str, sort: str, order: str) -> dict:
    df = read_csv(path)
    if search:
        mask = np.zeros(len(df), dtype=bool)
        for c in df.columns:
            mask |= df[c].astype(str).str.contains(search, case=False, regex=False).to_numpy()
        df = df[mask]
    if sort in df.columns:
        df = df.sort_values(sort, ascending=order != "desc", kind="stable")
    chunk = df.iloc[(page - 1) * size : page * size]
    rows = chunk.astype(object).where(chunk.notna(), None).to_dict("records")
    return {"columns": list(df.columns), "rows": rows, "total": len(df), "page": page, "size": size}


def _num(v):
    return None if pd.isna(v) else round(float(v), 4)
