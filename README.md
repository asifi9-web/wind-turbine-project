# Wind Turbine Data Analysis & Time Series Forecasting

A MERN application with a Python machine-learning service for analysing wind turbine SCADA data,
forecasting power output and screening for underperformance.

## Verification status (read this first)

| Part | Checked how | Status |
|---|---|---|
| ML service (preprocessing, training, prediction, anomalies, PDF) | 12 tests plus a full run over HTTP on 50,530 records | Passed |
| React interface (all pages, mobile width, dark mode) | Headless browser, with API responses built from real ML output | Passed, no console errors |
| Express: routing, auth guard, validation, CSV safety, query casting | 10 tests that need no database | Passed |
| **Express with a real MongoDB** (register, login, upload, training, history) | `backend/tests/e2e.mjs` | **Not run yet. Run it on your machine.** |

## Problem statement
Turbine output depends on changing wind conditions and can fall below the manufacturer's power curve.
Operators need to see that gap, anticipate short-term output and decide what to inspect.

## Objectives
Explore the data, compare regression models with an RNN/LSTM, forecast the next 10 minutes, and flag
unusual operation without claiming more than the data supports.

## Features
Accounts (JWT, bcrypt) · CSV upload with column mapping, preview, search, replace and delete ·
leakage-safe preprocessing · 11 EDA views with filters · 4 baseline regressors and an LSTM ·
single and date-range prediction with empirical ranges · anomaly screening · model ranking ·
prediction history · PDF and CSV reports · dark/light responsive dashboard.

## Technology stack
React, Vite, React Router, Recharts, Axios, Lucide, custom CSS · Node.js, Express, Mongoose,
JWT, bcrypt, Multer, zod · FastAPI, pandas, NumPy, scikit-learn, TensorFlow/Keras, Joblib,
Matplotlib, Seaborn, ReportLab.

**Why MERN?** One language across browser and server, JSON from end to end, and MongoDB stores
varied model results without migrations.
**Why Python for ML?** pandas, scikit-learn and Keras are the mature tools for this work. Running
them as a separate service keeps long training jobs from blocking the web API.

## Architecture
```
React :5173 ──/api──> Express :5000 ──> MongoDB
                         │
                         └─ HTTP + x-api-key ─> FastAPI :8000
                      storage/  uploads, cleaned data, saved models (shared folder)
```
Express and FastAPI must run on the same machine, or share the `storage/` folder.

## Folder structure
```
frontend/src/   components pages layouts services hooks context charts assets
backend/        config controllers middleware models routes services utils tests
ml-service/     main.py, app/{routes,preprocessing,models,training,prediction,evaluation,visualization}, tests
docs/           checklist, screenshots, sample report
storage/        created at runtime
```

## Dataset
"Wind Turbine SCADA Dataset" (`T1.csv`): 50,530 ten-minute records, January to December 2018.
Columns: `Date/Time` (`dd mm yyyy HH:MM`), `LV ActivePower (kW)`, `Wind Speed (m/s)`,
`Theoretical_Power_Curve (KWh)`, `Wind Direction (°)`. It is not bundled here. It is published on
[Kaggle](https://www.kaggle.com/datasets/berkerisen/wind-turbine-scada-dataset); testing used the copy in
[this GitHub repository](https://github.com/dominodatalab/reference-project-wind-turbine-scada/tree/master/data).
It has 57 negative power readings, 2,030 absent time slots, and no missing cells or duplicates.

## Preprocessing methodology
1. Parse dates, sort, drop duplicate timestamps.
2. Handle missing values (drop, or fill from earlier values only).
3. Split chronologically: 80% train (the last 10% of it for validation), 20% test.
4. Replace negative power with the **training-period mean** (1268.13 kW). The 1307.68 kW in the
   synopsis is the whole-file mean, which includes test data. `zero` and `keep` are also available.
5. Flag IQR outliers using training fences (not removed).
6. Add Month, ISO week, day of month and hour.
7. Fit `MinMaxScaler` on training rows only.

The 10-step windows are built separately inside each split and never span a time gap.

## Models
**Tasks.** *Forecast*: next 10-minute power from the previous 10 records. *Estimation*: power at the
same instant from current conditions. They answer different questions and are ranked separately.

**Baselines:** Linear Regression, Decision Tree, Random Forest, Gradient Boosting.

**LSTM (RNN):** input (10, 3) → LSTM(50, return sequences) → LSTM(50) → Dense(25, ReLU) → Dense(1).
32,301 trainable parameters. Adam, MSE loss, MAE metric, early stopping, batches in time order.

**Feature sets** (the synopsis does not name its three): `history` = past power, wind speed, wind
direction; `weather` = wind speed, theoretical power, wind direction.

**Metrics:** R², RMSE (penalises large misses), MAE (typical miss). The 90% range is taken from
validation errors at similar output levels. Its measured test coverage is shown per model and can be
below 90%.

## Results on T1.csv (test period 18 Oct to 31 Dec 2018)
| Forecast, next 10 min | R² | RMSE kW | MAE kW |
|---|---|---|---|
| Random Forest (history) | 0.9702 | 231.6 | 135.9 |
| Linear Regression (history) | 0.9700 | 232.3 | 137.7 |
| Gradient Boosting (history) | 0.9697 | 233.4 | 137.5 |
| *Persistence: repeat last value* | 0.9696 | 234.0 | **128.9** |
| **LSTM (history)** | 0.9682 | 239.2 | 147.9 |
| Decision Tree (history) | 0.9659 | 247.7 | 143.5 |
| Linear Regression (weather) | 0.8800 | 464.7 | 294.7 |
| LSTM (weather) | 0.8760 | 472.3 | 262.5 |

| Estimation, current conditions | R² | RMSE kW | MAE kW |
|---|---|---|---|
| Gradient Boosting | 0.9057 | 411.8 | 202.8 |
| Random Forest | 0.8995 | 425.3 | 204.7 |
| Decision Tree | 0.8955 | 433.7 | 204.8 |
| Linear Regression | 0.6913 | 745.3 | 299.1 |

**What this means.** At a 10-minute horizon the LSTM is **not** better than the baselines, or than
repeating the last value. Do not present it as superior on this evidence. Power changes little in 10
minutes, so persistence is hard to beat. Longer horizons would be the place to test an LSTM again.

Linear Regression is weak at estimation largely because `month` and `week` take values in the test
period that never occur in training. Removing them raised its R² to 0.90 but lowered the tree models,
so the features your requirements list were kept.

Retraining can move these numbers slightly.

## Anomaly screening
- **Confirmed:** negative output, or none while the curve expects at least 5% of rated power.
- **Statistical:** robust z-score beyond the threshold against typical output at that wind speed.
- **Possible maintenance indicator:** below 70% of the curve for at least an hour.

These describe the data. There are no fault labels or component sensors, so no failure is diagnosed.

## Database design
| Collection | Holds | Links |
|---|---|---|
| users | name, email, password hash, settings | |
| datasets | file path, size, column mapping | user |
| datasetmetadata | profile and statistics | user, dataset |
| preprocessingjobs | settings and report | user, dataset |
| modelconfigurations | training settings | user, dataset |
| modeltraininghistories | job status, model ids and metrics | user, dataset, configuration |
| predictions | inputs and model outputs | user, dataset |
| anomalyreports | counts, insights, episodes | user, dataset |
| activitylogs | actions | user |

All have timestamps. Every query is limited to the signed-in user. CSV and model files stay on disk.

## API (all under `/api`; all but register, login and health need `Authorization: Bearer <token>`)
| Area | Routes |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET, PUT /auth/profile`, `PUT /auth/password`, `GET /activity` |
| Datasets | `POST /datasets/upload` (field `file`), `GET /datasets`, `GET, DELETE /datasets/:id`, `GET /datasets/:id/preview`, `PUT /datasets/:id/mapping`, `PUT /datasets/:id/file` |
| Preprocessing | `GET, POST /preprocessing` |
| Analytics | `GET /analytics/overview`, `/analytics/eda`, `/analytics/correlation` (`?datasetId=`) |
| ML | `POST /ml/train`, `GET /ml/jobs/:id`, `GET /ml/models`, `GET /ml/models/:modelId`, `GET /ml/compare`, `POST /ml/predict`, `POST /ml/window`, `GET /ml/predictions`, `DELETE /ml/predictions/:id` |
| LSTM | `POST /lstm/train`, `GET /lstm/history`, `POST /lstm/predict` |
| Maintenance | `GET /maintenance/anomalies`, `GET /maintenance/insights` |
| Reports | `GET /reports/summary`, `GET /reports/export?format=pdf\|csv&type=metrics\|anomalies\|predictions\|cleaned` |

FastAPI (internal, header `x-api-key`): `/datasets/profile`, `/datasets/preview`, `/preprocess`,
`/analytics/eda`, `/ml/train`, `/lstm/train`, `/jobs/{id}`, `/models/{id}`, `/predict`,
`/predict/window`, `/maintenance`, `/reports/pdf`. Interactive docs are behind the same key.

## Installation
Needs Node.js 22 LTS, Python 3.10 to 3.13, and MongoDB (local install, Atlas, or `docker compose up -d`).

```bash
cp .env.example .env          # Windows: copy .env.example .env   then set the two secrets

cd ml-service
python -m venv venv
source venv/bin/activate      # Windows: venv\Scripts\activate
pip install -r requirements.txt

cd ../backend && npm install
cd ../frontend && npm install
```

## Environment configuration
One `.env` at the project root serves both servers; see `.env.example`. Optional: `STORAGE_DIR`
(use an absolute path, so both servers resolve the same folder).

## Run (three terminals)
```bash
cd ml-service && uvicorn main:app --port 8000 --env-file ../.env   # with the venv active
cd backend && npm start
cd frontend && npm run dev                                          # open http://localhost:5173
```

## Model training
1. Register, then upload `T1.csv` under **Datasets**.
2. **Preprocessing** → Run.
3. **ML models** → train (repeat for the estimation task). About 1 minute per set on 4 CPU cores.
4. **LSTM / RNN** → Start training. About 1 to 2 minutes.

## Prediction
Open **Prediction**, pick a model, then either load 10 real records (or type them), enter current
conditions (estimation models), or choose a date range of up to 31 days.

## Testing
```bash
cd ml-service && SCADA_CSV=/path/to/T1.csv pytest -q tests    # without SCADA_CSV a small test fixture is used
cd backend && npm test
cd backend && node tests/e2e.mjs /path/to/T1.csv              # needs all servers and MongoDB running
```
`e2e.mjs` creates a test account and deletes the dataset it uploads.

## Screenshots
Interface rendered with real model outputs (account details are placeholders).

![Dashboard](docs/screenshots/dashboard.png)
![Exploratory analysis](docs/screenshots/eda.png)
![LSTM](docs/screenshots/lstm.png)
![Maintenance](docs/screenshots/maintenance.png)
![Comparison](docs/screenshots/compare.png)
![Prediction](docs/screenshots/predict.png)

## Limitations and future enhancements
Training jobs are held in memory, so restarting the ML service cancels them. The login token is kept
in browser storage. This setup is for local use; add HTTPS before exposing it.
Next steps: multi-step horizons, weather-forecast inputs, a job queue, fault-labelled data.
