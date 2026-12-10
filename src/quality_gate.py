"""Lightweight quality gate for the retraining pipeline.

Data gate  — called in CI after the cleaner, before training.
Model gate — called inside train.py, after evaluation, before saving.

CLI:
  python -m src.quality_gate data data/olx/olx_augmented.csv
"""
from __future__ import annotations
import json, sys
from pathlib import Path
import numpy as np
import pandas as pd

# ---------------- thresholds ----------------
DATA_CFG = dict(
    required_cols=["ad_id", "make", "model", "condition", "city",
                   "price_pkr", "listing_datetime_utc"],
    min_rows=5_000,
    max_null_fraction=0.30,
    price_min_pkr=1_000,
    price_max_pkr=10_000_000,
    max_duplicate_ad_id_rate=0.05,   # warn-only (append mode)
)
MODEL_CFG = dict(
    max_mape_regression=0.05,        # +5% worse than champion = fail
    max_rmse_regression=0.05,
    min_r2=0.40,
)

# ---------------- data gate ----------------
def validate_dataset(df: pd.DataFrame) -> tuple[list[str], list[str]]:
    errors, warnings = [], []

    missing = [c for c in DATA_CFG["required_cols"] if c not in df.columns]
    if missing:
        return [f"missing columns: {missing}"], warnings

    if len(df) < DATA_CFG["min_rows"]:
        errors.append(f"row_count={len(df)} < {DATA_CFG['min_rows']}")

    for col in ["ad_id", "make", "condition", "city", "price_pkr"]:
        frac = df[col].isna().mean()
        if frac > DATA_CFG["max_null_fraction"]:
            errors.append(f"null_rate[{col}]={frac:.1%} > {DATA_CFG['max_null_fraction']:.0%}")

    prices = df["price_pkr"].dropna()
    if (prices < DATA_CFG["price_min_pkr"]).any():
        errors.append(f"{int((prices < DATA_CFG['price_min_pkr']).sum())} prices < {DATA_CFG['price_min_pkr']} PKR")
    if (prices > DATA_CFG["price_max_pkr"]).any():
        errors.append(f"{int((prices > DATA_CFG['price_max_pkr']).sum())} prices > {DATA_CFG['price_max_pkr']} PKR")

    dup_rate = float(df["ad_id"].duplicated().mean())
    if dup_rate > DATA_CFG["max_duplicate_ad_id_rate"]:
        warnings.append(f"duplicate ad_id rate={dup_rate:.1%} — append mode accumulates dupes, dedupe recommended")
    return errors, warnings

# ---------------- model gate ----------------
def compute_metrics(y_true, y_pred) -> dict:
    y_true = np.asarray(y_true, float); y_pred = np.asarray(y_pred, float)
    m = ~(np.isnan(y_true) | np.isnan(y_pred))
    y_true, y_pred = y_true[m], y_pred[m]
    if len(y_true) == 0:
        return {"mae": float("nan"), "rmse": float("nan"), "mape": float("nan"),
                "r2": float("nan"), "n": 0}
    mae  = float(np.mean(np.abs(y_true - y_pred)))
    rmse = float(np.sqrt(np.mean((y_true - y_pred) ** 2)))
    mape = float(np.mean(np.abs((y_true - y_pred) / np.clip(np.abs(y_true), 1e-9, None))))
    ss_res = float(np.sum((y_true - y_pred) ** 2))
    ss_tot = float(np.sum((y_true - y_true.mean()) ** 2))
    r2 = 1.0 - ss_res / ss_tot if ss_tot > 0 else 0.0
    return {"mae": mae, "rmse": rmse, "mape": mape, "r2": r2, "n": int(len(y_true))}

def compare_to_champion(new: dict, champ: dict) -> list[str]:
    errors = []
    for key, tol in [("mape", MODEL_CFG["max_mape_regression"]),
                     ("rmse", MODEL_CFG["max_rmse_regression"])]:
        old, cur = champ.get(key), new.get(key)
        if old is None or cur is None or old <= 0 or not np.isfinite(cur):
            continue
        rel = (cur - old) / old
        if rel > tol:
            errors.append(f"{key.upper()} regressed {rel:+.1%} ({old:.4f} → {cur:.4f})")
    if new.get("r2", 0) < MODEL_CFG["min_r2"]:
        errors.append(f"R²={new['r2']:.3f} < {MODEL_CFG['min_r2']}")
    return errors

def validate_predictions(y_pred) -> list[str]:
    y_pred = np.asarray(y_pred, float)
    errors = []
    if np.isnan(y_pred).any():
        errors.append(f"{int(np.isnan(y_pred).sum())} NaN predictions")
        return errors
    if (y_pred < 0).any():
        errors.append(f"{int((y_pred < 0).sum())} negative predictions")
    med = float(np.median(y_pred))
    if med > 0 and (y_pred > med * 30).any():
        errors.append(f"{int((y_pred > med * 30).sum())} predictions > 30× median")
    return errors

# ---------------- CLI ----------------
def _cli():
    if len(sys.argv) < 3:
        print("usage: python -m src.quality_gate data <path>"); sys.exit(2)
    stage, path = sys.argv[1], Path(sys.argv[2])

    if stage == "data":
        if not path.exists():
            print(f"[DATA GATE FAIL] missing {path}"); sys.exit(1)
        df = pd.read_csv(path)
        errors, warnings = validate_dataset(df)
        for w in warnings:
            print(f"[warn] {w}")
        if errors:
            print("[DATA GATE FAIL]")
            for e in errors: print(f"  - {e}")
            sys.exit(1)
        print(f"[DATA GATE PASS] rows={len(df)}")
        return

    print(f"unknown stage: {stage}"); sys.exit(2)

if __name__ == "__main__":
    _cli()
