"""Export monitoring metrics to JSON files that the frontend /admin-monitoring
page fetches at runtime. Called from the retrain workflow after train.py.
"""
from pathlib import Path
import json
import sys
import numpy as np
import pandas as pd
import joblib
from sklearn.model_selection import train_test_split

BASE_DIR = Path(__file__).resolve().parents[2]
DATA     = BASE_DIR / "data" / "olx" / "olx_augmented.csv"
MODEL    = BASE_DIR / "models" / "latest_model.joblib"
HISTORY  = BASE_DIR / "models" / "model_performance_history.csv"
OUT      = BASE_DIR / "frontend" / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

failures = []


def _dump(name: str, obj) -> None:
    (OUT / name).write_text(json.dumps(obj, indent=2, default=str))
    print(f"  ✓ {name}")


def _step(name: str, fn):
    try:
        fn()
    except Exception as e:
        failures.append(f"{name}: {type(e).__name__}: {e}")
        print(f"  ✗ {name} FAILED — {type(e).__name__}: {e}")


def _preprocess(df: pd.DataFrame) -> pd.DataFrame:
    """Replicate train.py's cleaning, since we're feeding the raw CSV."""
    # ram_capacity: '6GB' / '12/16GB' → 6.0 / 12.0
    if "ram_capacity" in df.columns and not pd.api.types.is_numeric_dtype(df["ram_capacity"]):
        s = df["ram_capacity"].astype(str)
        s = s.str.replace("GB", "", case=False, regex=False)
        s = s.str.replace(r"/[0-9]+", "", regex=True)
        df["ram_capacity"] = pd.to_numeric(s, errors="coerce")

    # os_family: 'iOS 18' / 'Android 15, …' → 'ios' / 'android'
    if "os_family" in df.columns:
        df["os_family"] = np.where(
            df["os_family"].astype(str).str.lower().str.contains("ios", regex=True),
            "ios", "android",
        )

    # mah_per_inches engineered feature
    if "mah_per_inches" not in df.columns:
        df["mah_per_inches"] = df["battery_mah"] / df["display_size_inches"].replace(0, np.nan)

    return df


def export_all() -> None:
    # 1. history.json + 2. latest_metrics.json
    def s_hist():
        hist = pd.read_csv(HISTORY)
        hist["saved_at_utc"] = hist["saved_at_utc"].astype(str)
        _dump("history.json", hist.to_dict("records"))
        _dump("latest_metrics.json", hist.iloc[-1].to_dict() if len(hist) else {})
    _step("history + latest_metrics", s_hist)

    # Load model + rebuild hold-out set
    df = _preprocess(pd.read_csv(DATA))
    pipe = joblib.load(MODEL)
    _, test = train_test_split(df, test_size=0.2, random_state=42)
    y_true = test["price_pkr"].to_numpy()
    y_pred = np.expm1(pipe.predict(test.drop(columns=["price_pkr"])))

    # 3. pred_vs_actual.json
    def s3():
        rng = np.random.default_rng(42)
        idx = rng.choice(len(y_true), size=min(500, len(y_true)), replace=False)
        _dump("pred_vs_actual.json", [
            {"actual": float(y_true[i]), "predicted": float(y_pred[i])} for i in idx
        ])
    _step("pred_vs_actual", s3)

    # 4. residuals.json
    def s4():
        res = (y_pred - y_true) / np.clip(y_true, 1, None) * 100
        counts, edges = np.histogram(res, bins=40)
        _dump("residuals.json", [
            {"bin": float((edges[i] + edges[i+1]) / 2), "count": int(counts[i])}
            for i in range(len(counts))
        ])
    _step("residuals", s4)

    # 5. error_by_band.json
    def s5():
        bands = pd.qcut(y_true, q=5, labels=["Q1 (cheap)", "Q2", "Q3", "Q4", "Q5 (flagship)"])
        errs = np.abs(y_true - y_pred) / np.clip(y_true, 1, None) * 100
        band_df = (pd.DataFrame({"band": bands, "err": errs})
                     .groupby("band", observed=True)["err"]
                     .agg(["mean", "median"]).reset_index())
        _dump("error_by_band.json", [
            {"band": str(r["band"]), "mean": float(r["mean"]), "median": float(r["median"])}
            for _, r in band_df.iterrows()
        ])
    _step("error_by_band", s5)

    # 6. feature_importance.json
    def s6():
        from sklearn.inspection import permutation_importance
        X_test = test.drop(columns=["price_pkr"])
        y_test_log = np.log1p(test["price_pkr"])
        pi = permutation_importance(pipe, X_test, y_test_log,
                                    n_repeats=3, random_state=42, n_jobs=1)
        imp_df = (pd.DataFrame({"feature": X_test.columns, "importance": pi.importances_mean})
                    .sort_values("importance", ascending=True).tail(12))
        _dump("feature_importance.json", [
            {"feature": r.feature, "importance": float(r.importance)}
            for _, r in imp_df.iterrows()
        ])
    _step("feature_importance", s6)


if __name__ == "__main__":
    print("Exporting monitoring data for the frontend…")
    export_all()
    if failures:
        print(f"\n⚠  {len(failures)} step(s) failed:")
        for f in failures:
            print(f"   - {f}")
        sys.exit(1)
    print(f"\n✓ Done. All JSON files are in {OUT}")