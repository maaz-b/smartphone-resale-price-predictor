"""Export monitoring metrics to JSON files that the frontend /admin-monitoring
page fetches at runtime. Called from the retrain workflow after train.py.

Reads from:  models/model_performance_history.csv
Writes to:   frontend/public/data/*.json

The CSV is never moved or modified — only read.
"""
from pathlib import Path
import json
import numpy as np
import pandas as pd
import joblib
from sklearn.model_selection import train_test_split

BASE_DIR = Path(__file__).resolve().parents[2]
DATA     = BASE_DIR / "data" / "olx" / "olx_augmented_cleaned.csv"
MODEL    = BASE_DIR / "models" / "latest_model.joblib"
HISTORY  = BASE_DIR / "models" / "model_performance_history.csv"

# Frontend serves static files from public/ — this is where Vite picks them up.
OUT = BASE_DIR / "frontend" / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)


def _dump(name: str, obj) -> None:
    (OUT / name).write_text(json.dumps(obj, indent=2, default=str))
    print(f"  → {OUT / name}")


def export_all() -> None:
    # ------------------------------------------------------------------
    # 1. history.json — one object per row of model_performance_history.csv
    # ------------------------------------------------------------------
    hist = pd.read_csv(HISTORY)
    hist["saved_at_utc"] = hist["saved_at_utc"].astype(str)
    _dump("history.json", hist.to_dict("records"))

    # ------------------------------------------------------------------
    # 2. latest_metrics.json — the last row, for KPI cards
    # ------------------------------------------------------------------
    latest = hist.iloc[-1].to_dict() if len(hist) else {}
    _dump("latest_metrics.json", latest)

    # ------------------------------------------------------------------
    # Rebuild the hold-out set exactly as train.py does
    # ------------------------------------------------------------------
    df = pd.read_csv(DATA)
    pipe = joblib.load(MODEL)
    _, test = train_test_split(df, test_size=0.2, random_state=42)
    y_true = test["price_pkr"].to_numpy()
    y_pred = np.expm1(pipe.predict(test.drop(columns=["price_pkr"])))

    # ------------------------------------------------------------------
    # 3. pred_vs_actual.json — 500 sampled scatter points
    # ------------------------------------------------------------------
    rng = np.random.default_rng(42)
    idx = rng.choice(len(y_true), size=min(500, len(y_true)), replace=False)
    _dump("pred_vs_actual.json", [
        {"actual": float(y_true[i]), "predicted": float(y_pred[i])}
        for i in idx
    ])

    # ------------------------------------------------------------------
    # 4. residuals.json — 40-bin histogram of (pred − actual) / actual * 100
    # ------------------------------------------------------------------
    res_pct = (y_pred - y_true) / np.clip(y_true, 1, None) * 100
    counts, edges = np.histogram(res_pct, bins=40)
    _dump("residuals.json", [
        {"bin": float((edges[i] + edges[i + 1]) / 2), "count": int(counts[i])}
        for i in range(len(counts))
    ])

    # ------------------------------------------------------------------
    # 5. error_by_band.json — APE by price quintile
    # ------------------------------------------------------------------
    bands = pd.qcut(y_true, q=5,
                    labels=["Q1 (cheap)", "Q2", "Q3", "Q4", "Q5 (flagship)"])
    errs  = np.abs(y_true - y_pred) / np.clip(y_true, 1, None) * 100
    band_df = (
        pd.DataFrame({"band": bands, "err": errs})
        .groupby("band", observed=True)["err"]
        .agg(["mean", "median"])
        .reset_index()
    )
    _dump("error_by_band.json", [
        {"band": str(r["band"]), "mean": float(r["mean"]), "median": float(r["median"])}
        for _, r in band_df.iterrows()
    ])

    # ------------------------------------------------------------------
    # 6. feature_importance.json — permutation importance, top 12
    # ------------------------------------------------------------------
    from sklearn.inspection import permutation_importance
    X_test = test.drop(columns=["price_pkr"])
    y_test_log = np.log1p(test["price_pkr"])
    pi = permutation_importance(pipe, X_test, y_test_log,
                                n_repeats=5, random_state=42, n_jobs=-1)
    imp_df = (
        pd.DataFrame({"feature": X_test.columns, "importance": pi.importances_mean})
        .sort_values("importance", ascending=True)
        .tail(12)
    )
    _dump("feature_importance.json", [
        {"feature": r.feature, "importance": float(r.importance)}
        for _, r in imp_df.iterrows()
    ])


if __name__ == "__main__":
    print("Exporting monitoring data for the frontend…")
    export_all()
    print(f"\nDone. JSON files are in {OUT}")
