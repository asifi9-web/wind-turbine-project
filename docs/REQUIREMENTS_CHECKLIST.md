# Requirements checklist and architecture

## Architecture

```
React (Vite) :5173  ──/api──>  Express :5000  ──>  MongoDB (users, metadata, history)
                                    │
                                    └──HTTP + shared key──>  FastAPI :8000
                                                              pandas, scikit-learn, Keras
                     storage/ (CSV files, cleaned data, .joblib and .keras models)
```

- Only Express is public. It handles sign-in and ownership checks, then calls the ML service.
- CSV files and model files live on disk. MongoDB holds references and metadata only.
- Training runs as a background job in the Python service; the browser polls for status.

## Collections
users, datasets, datasetmetadata, preprocessingjobs, modelconfigurations,
modeltraininghistories, predictions, anomalyreports, activitylogs.

## Checklist

| # | Requirement | Where |
|---|---|---|
| 1 | Register, login, JWT, bcrypt, profile | Express, Login/Profile pages |
| 2 | CSV upload, column validation and mapping, preview, search, replace, delete | Dataset page |
| 3 | Missing values, duplicates, statistics | Dataset page |
| 4 | Date parsing, negative power, outliers, Month/Week/Day/Hour, split, MinMaxScaler fit on train only | Preprocessing page |
| 5 | All 11 EDA views with date, wind speed, direction and power filters | EDA page |
| 6 | Linear Regression, Decision Tree, Random Forest, Gradient Boosting; R², RMSE, MAE; scatter, residual, error plots; ranking; Joblib | ML Models, Comparison |
| 7 | LSTM(50) → LSTM(50) → Dense(25, relu) → Dense(1), (10,3), Adam, MSE+MAE, 80/20, 10% validation, early stopping, curves, parameter count | LSTM page |
| 8 | Prediction from saved models, history, empirical uncertainty range | Prediction, History |
| 9 | Anomalies and maintenance indicators, with no claims of specific faults | Maintenance page |
| 10 | PDF and CSV reports | Reports page |
| 11 | 7 KPI cards, 6 dashboard charts, dark/light, responsive | Dashboard, layout |
| 12 | Settings | Settings page |
| 13 | Tests and README | tests/, README.md |

## Ambiguities and the choices made

1. **Which 3 LSTM features?** Not named. Default `history`: past active power, wind speed,
   wind direction, predicting the next 10-minute step. Alternative `weather`: wind speed,
   theoretical power, wind direction. 3 features reproduces exactly 32,301 parameters.
2. **Which baseline algorithms?** Not named. The four suggested ones are used.
3. **Negative power replacement.** The synopsis quotes ~1307.68 kW, which is the mean of the
   whole file and so leaks test data. The training-period mean is used by default.
   `zero` and `keep` are also offered.
4. **Fair comparison.** A regressor reading same-time wind speed answers an easier question than
   a forecaster. Models are ranked only within the same task: `forecast` (10-step window)
   or `estimation` (current conditions). A persistence baseline (next = last) is included.
5. **Gaps in timestamps.** 2,030 ten-minute slots are absent. Sequences never span a gap.
6. **"Week" and "Day".** ISO week of year and day of month.
7. **Dataset.** None was attached. Testing uses a public copy of T1.csv (50,530 rows).
