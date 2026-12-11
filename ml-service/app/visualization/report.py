"""PDF report built from stored results, with Matplotlib/Seaborn figures."""
import io
from xml.sax.saxutils import escape

import matplotlib

matplotlib.use("Agg")
import seaborn as sns
from matplotlib.figure import Figure
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.evaluation import anomalies
from app.models import store
from app.preprocessing import loader
from app.visualization import eda

TEAL = colors.HexColor("#0f766e")
STYLES = getSampleStyleSheet()


def _figure(draw, width=170, height=70):
    fig = Figure(figsize=(width / 25.4, height / 25.4), dpi=170)
    ax = fig.subplots()
    draw(ax)
    ax.tick_params(labelsize=7)
    fig.tight_layout()
    buf = io.BytesIO()
    fig.savefig(buf, format="png")
    buf.seek(0)
    return Image(buf, width=width * mm, height=height * mm)


def _table(rows, widths=None):
    cell = STYLES["BodyText"].clone("cell", fontSize=8, leading=10)
    head = cell.clone("head", textColor=colors.white)
    data = [[Paragraph(escape(str(v)), head if i == 0 else cell) for v in row] for i, row in enumerate(rows)]
    table = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), TEAL), ("GRID", (0, 0), (-1, -1), 0.3, colors.lightgrey),
        ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return table


def build(payload: dict) -> bytes:
    path, mapping = payload["path"], payload["mapping"]
    prep = payload.get("preprocessing")
    models = [store.meta(i) for i in payload.get("modelIds", [])]
    profile = loader.profile(path, mapping)
    data = eda.build(path, mapping, {})
    maint = anomalies.detect(path, mapping, {})
    story = []

    def h(text, level=2):
        story.append(Paragraph(escape(text), STYLES[f"Heading{level}"]))

    def p(text):
        story.append(Paragraph(escape(text), STYLES["BodyText"]))
        story.append(Spacer(1, 2 * mm))

    h("Wind Turbine Data Analysis & Time Series Forecasting", 1)
    p(f"Report for dataset: {payload.get('datasetName', 'dataset')}. Generated {payload.get('generatedAt', '')}.")

    h("1. Dataset overview")
    story.append(_table([["Measure", "Value"], ["Records", f"{profile['records']:,}"], ["Columns", profile["features"]],
                         ["Period", f"{profile.get('start', '')[:10]} to {profile.get('end', '')[:10]}"],
                         ["Missing values", sum(profile["missing"].values())], ["Duplicate rows", profile["duplicates"]],
                         ["Missing 10-minute intervals", profile.get("missingIntervals")],
                         ["Negative power readings", profile.get("negativePower")]]))

    h("2. Preprocessing")
    if prep:
        o, s = prep["options"], prep["splits"]
        story.append(_table([["Step", "Detail"],
                             ["Negative power", f"{prep['negativeValues']} readings; strategy {o['negativeStrategy']}; "
                                                f"replacement {prep['replacementValue']}"],
                             ["Missing values", f"strategy {o['missingStrategy']}; {prep['rowsDroppedMissing']} rows dropped"],
                             ["Features added", "Month, ISO week, day of month, hour"],
                             ["Scaling", "MinMaxScaler fitted on training rows only"]]
                            + [[f"{k.title()} split", f"{v['rows']:,} rows, {v['start'][:10]} to {v['end'][:10]}"]
                               for k, v in s.items()], [45 * mm, 125 * mm]))
    else:
        p("Preprocessing has not been run for this dataset.")

    h("3. Exploratory data analysis")

    def curve(ax):
        pc = data["powerCurve"]
        ax.plot([x["windSpeed"] for x in pc], [x["theoretical"] for x in pc], label="Theoretical")
        ax.plot([x["windSpeed"] for x in pc], [x["actual"] for x in pc], label="Actual (median)")
        ax.set_xlabel("Wind speed (m/s)", fontsize=8)
        ax.set_ylabel("kW", fontsize=8)
        ax.legend(fontsize=7)

    def monthly(ax):
        m = data["monthly"]
        ax.bar([x["month"][2:] for x in m], [x["energyMWh"] for x in m], color="#0f766e")
        ax.set_ylabel("MWh", fontsize=8)

    def heat(ax):
        c = data["correlation"]
        sns.heatmap(c["matrix"], xticklabels=c["labels"], yticklabels=c["labels"], vmin=-1, vmax=1,
                    cmap="vlag", annot=True, fmt=".2f", annot_kws={"size": 5}, ax=ax)

    story += [_figure(curve), _figure(monthly), _figure(heat, 150, 105)]

    h("4. Model configurations and evaluation")
    if models:
        rows = [["Model", "Task", "R²", "RMSE (kW)", "MAE (kW)", "Parameters"]]
        for m in sorted(models, key=lambda x: (x["task"], x["metrics"]["rmse"])):
            r = m["metrics"]
            task = m["task"] + (f" ({m['preset']})" if m.get("preset") else "")
            rows.append([m["name"], task, f"{r['r2']:.4f}", f"{r['rmse']:.1f}", f"{r['mae']:.1f}",
                         ", ".join(f"{k}={v}" for k, v in m["params"].items()) or "defaults"])
        story.append(_table(rows, [30 * mm, 30 * mm, 17 * mm, 20 * mm, 20 * mm, 53 * mm]))
        p("Compare models only within one task: forecast and estimation answer different questions.")
    else:
        p("No models have been trained for this dataset.")

    lstm = min((m for m in models if m["kind"] == "lstm"), key=lambda m: m["metrics"]["rmse"], default=None)
    h("5. LSTM architecture and training")
    if lstm:
        story.append(_table([["Layer", "Units", "Output shape", "Parameters"]]
                            + [[a["layer"], a["units"], a["outputShape"], f"{a['params']:,}"] for a in lstm["architecture"]]))
        p(f"Trainable parameters: {lstm['trainableParameters']:,}. Inputs: {', '.join(lstm['features'])}. "
          f"Epochs run: {lstm['epochsRun']} (best {lstm['bestEpoch']}).")

        def loss(ax):
            e = [x["epoch"] for x in lstm["history"]]
            ax.plot(e, [x["loss"] for x in lstm["history"]], label="Training")
            ax.plot(e, [x["valLoss"] for x in lstm["history"]], label="Validation")
            ax.set_yscale("log")
            ax.set_xlabel("Epoch", fontsize=8)
            ax.set_ylabel("MSE (scaled)", fontsize=8)
            ax.legend(fontsize=7)

        def series(ax):
            s = lstm["plots"]["series"]
            ax.plot([x["actual"] for x in s], label="Actual", lw=0.9)
            ax.plot([x["predicted"] for x in s], label="Predicted", lw=0.9)
            ax.set_xlabel("Last test records (10-minute steps)", fontsize=8)
            ax.set_ylabel("kW", fontsize=8)
            ax.legend(fontsize=7)

        story += [_figure(loss, height=60)]
        h("6. Actual versus predicted")
        story.append(_figure(series))
    else:
        p("The LSTM has not been trained.")

    h("7. Anomaly analysis")
    story.append(_table([["Category", "Count"], ["Confirmed anomalies (records)", maint["counts"]["confirmed"]],
                         ["Statistical anomalies (records)", maint["counts"]["statistical"]],
                         ["Possible maintenance indicators (episodes)", maint["counts"]["indicator"]]]))
    for item in maint["insights"]:
        p(f"{item['title']}: {item['detail']}")

    h("8. Conclusions")
    for task in ("forecast", "estimation"):
        group = [m for m in models if m["task"] == task]
        if group:
            best = min(group, key=lambda x: x["metrics"]["rmse"])
            p(f"Best {task} model: {best['name']} with RMSE {best['metrics']['rmse']:.1f} kW "
              f"and R² {best['metrics']['r2']:.4f} on the test period.")
    if lstm:
        diff = (lstm["persistence"]["rmse"] - lstm["metrics"]["rmse"]) / lstm["persistence"]["rmse"]
        p(f"Persistence (next value equals the last one) has RMSE {lstm['persistence']['rmse']:.1f} kW; "
          f"the LSTM is {abs(diff):.1%} {'better' if diff > 0 else 'worse'}.")
    p("No fault labels or component sensors are present, so no specific mechanical failure can be identified.")

    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                      title="Wind turbine analysis report").build(story)
    return buf.getvalue()
