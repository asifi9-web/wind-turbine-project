"""The RNN/LSTM model: LSTM(50) -> LSTM(50) -> Dense(25, relu) -> Dense(1)."""
import joblib
import numpy as np
from sklearn.preprocessing import MinMaxScaler

from app.config import WINDOW
from app.evaluation import metrics
from app.models import store
from app.preprocessing import pipeline


def build_model(n_features: int = 3):
    from tensorflow import keras

    model = keras.Sequential([
        keras.layers.Input(shape=(WINDOW, n_features)),
        keras.layers.LSTM(50, return_sequences=True),
        keras.layers.LSTM(50, return_sequences=False),
        keras.layers.Dense(25, activation="relu"),
        keras.layers.Dense(1),
    ])
    model.compile(optimizer="adam", loss="mean_squared_error", metrics=["mae"])
    return model


def architecture(model) -> list:
    return [{"layer": layer.__class__.__name__, "units": layer.units,
             "outputShape": str(layer.output.shape), "params": int(layer.count_params())}
            for layer in model.layers]


def train(update, processed_id: str, preset: str, epochs: int, batch_size: int, patience: int) -> dict:
    from tensorflow import keras

    keras.utils.set_random_seed(42)
    df = pipeline.load_processed(processed_id)
    features = pipeline.PRESETS[preset]
    parts = {s: pipeline.windows(df[df["split"] == s].reset_index(drop=True), features)
             for s in ("train", "validation", "test")}

    x_scaler = MinMaxScaler().fit(parts["train"][0].reshape(-1, len(features)))
    y_scaler = MinMaxScaler().fit(parts["train"][1].reshape(-1, 1))
    X = {s: x_scaler.transform(p[0].reshape(-1, len(features))).reshape(p[0].shape).astype("float32")
         for s, p in parts.items()}
    Y = {s: y_scaler.transform(p[1].reshape(-1, 1)).astype("float32") for s, p in parts.items()}

    model = build_model(len(features))
    history: list[dict] = []

    class Progress(keras.callbacks.Callback):
        def on_epoch_end(self, epoch, logs=None):
            history.append({"epoch": epoch + 1, "loss": float(logs["loss"]), "mae": float(logs["mae"]),
                            "valLoss": float(logs["val_loss"]), "valMae": float(logs["val_mae"])})
            update(progress=(epoch + 1) / epochs, message=f"Epoch {epoch + 1} of {epochs}",
                   result={"history": list(history)})

    stopper = keras.callbacks.EarlyStopping(monitor="val_loss", patience=patience, restore_best_weights=True)
    update(message="Training LSTM")
    # shuffle=False keeps batches in time order.
    model.fit(X["train"], Y["train"], validation_data=(X["validation"], Y["validation"]),
              epochs=epochs, batch_size=batch_size, shuffle=False, verbose=0,
              callbacks=[Progress(), stopper])

    def predict(split):
        scaled = model.predict(X[split], batch_size=1024, verbose=0)
        return y_scaler.inverse_transform(scaled).ravel()

    pred_val, pred_test = predict("validation"), predict("test")
    y_test, times, last = parts["test"][1], parts["test"][2], parts["test"][3]
    interval = metrics.fit_interval(parts["validation"][1], pred_val)

    model_id, folder = store.new_model_dir()
    model.save(folder / "model.keras")
    joblib.dump({"x": x_scaler, "y": y_scaler}, folder / "scalers.joblib")
    return store.save_meta(folder, {
        "modelId": model_id, "kind": "lstm", "algorithm": "lstm", "name": "LSTM (RNN)",
        "task": "forecast", "preset": preset, "features": features, "processedId": processed_id,
        "params": {"epochs": epochs, "batchSize": batch_size, "patience": patience},
        "trainableParameters": int(sum(np.prod(w.shape) for w in model.trainable_weights)),
        "architecture": architecture(model), "history": history,
        "epochsRun": len(history),
        "bestEpoch": int(np.argmin([h["valLoss"] for h in history])) + 1,
        "trainSamples": int(len(parts["train"][1])),
        "metrics": metrics.scores(y_test, pred_test),
        "validationMetrics": metrics.scores(parts["validation"][1], pred_val),
        "persistence": metrics.scores(y_test, np.asarray(last)),
        "interval": interval, "intervalCoverage": metrics.coverage(interval, y_test, pred_test),
        "plots": metrics.plot_data(y_test, pred_test, times),
    })
