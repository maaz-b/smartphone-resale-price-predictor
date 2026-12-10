# Smartphone Resale Price Predictor — Pakistan (OLX)

A machine-learning regression system that predicts the **asking price (PKR)** of a used or new smartphone listing on OLX Pakistan from its specifications, condition, and location.

[![Live Demo](https://img.shields.io/badge/Live_Predictor-gh--pages-blue?style=flat-square)](https://maaz-b.github.io/smartphone-resale-price-predictor/)
[![Monitoring Dashboard](https://img.shields.io/badge/Monitoring_Dashboard-Live-success?style=flat-square)](https://maaz-b.github.io/smartphone-resale-price-predictor/admin-monitoring)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![scikit-learn](https://img.shields.io/badge/scikit--learn-1.3+-F7931E?style=flat-square&logo=scikit-learn&logoColor=white)](https://scikit-learn.org/)

**Final model:** tuned Random Forest on log-transformed price
**Test result:** MAPE **18.9%**, R² **0.892**, MAE **PKR 18,327**

---

## 1. Problem

Pakistan's second-hand smartphone market has no reliable price reference. Sellers guess, buyers distrust, and listings are routinely overpriced. This project builds a spec-driven price estimator that gives both parties a defensible anchor, using 9,560 real OLX listings enriched with a phone-specifications database.

## 2. Dataset

| Property | Value |
|---|---|
| Raw listings | 9,560 |
| Columns | 27 |
| After cleaning | 5,623 |
| Coverage | 135+ cities, ~450 device models |

**Features:** make, model, chipset, OS family, condition, storage, RAM, battery, display, camera, release year, PTA approval, repair status, city, latitude/longitude, listing date.

**Dropped up front:** `battery_health` (72% missing), `cycle_count` (97%), `charging_watts` (73%) — too sparse for reliable imputation.

## 3. Methodology

**Cleaning & preprocessing:**
- Parsed `ram_capacity` (`"8GB"`, `"12/16GB"` → integers); collapsed `os_family` to ios/android
- Rare-category binning: categories with <20 rows → `"Other"` (reduced `chipset` 231→60, `city` 135→23)
- Numeric → median impute + StandardScaler
- Low-cardinality cats (`os_family`, `condition`, `make`) → one-hot
- High-cardinality cats (`city`, `chipset`) → target encoding with inner K-fold to prevent leakage

**Feature engineering:**
- `mah_per_inches` = battery / screen size (r = −0.20 with price)
- `device_age` = listing year − release year (r = −0.35)

**Target:** `log1p(price_pkr)` to correct right-skew; predictions inverted with `expm1`.

**Bogus-ad filter:** Rule-based removal of scam/installment listings — placeholder prices, impossible RAM/price combos, Apple price floors, and prices outside `[0.28×, 3.5×]` of the make-and-age-cohort median. Removed 546 rows (8.8%).

**Models benchmarked:** Linear, Ridge, Lasso, LassoCV, ElasticNetCV, Decision Tree, Random Forest, LightGBM, CatBoost, XGBoost — all under 5-fold CV. GridSearchCV tuning on Random Forest (144 combos) and XGBoost (192 combos).

## 4. Results

### Cross-validated MAPE (5-fold, training set)

| Model | Raw data | After bogus-ad removal |
|---|---:|---:|
| Linear Regression | 37.6% | 24.7% |
| Ridge | 37.6% | 24.7% |
| Decision Tree | 37.3% | 25.1% |
| Random Forest | 30.5% | 19.9% |
| CatBoost | 29.7% | 20.0% |
| XGBoost | 31.6% | 20.2% |
| **Random Forest (tuned)** | — | **19.5%** |
| XGBoost (tuned) | — | 19.4% |

> Lasso with default `α=1` collapsed to a constant prediction (R² ≈ 0); `LassoCV` fixed it.

### Hold-out test (tuned Random Forest)

| MAE | RMSE | MAPE | R² | R² (log) |
|---:|---:|---:|---:|---:|
| PKR 18,327 | PKR 30,755 | **18.9%** | **0.892** | 0.907 |

Test MAPE (18.9%) matches CV (19.5%) — no overfitting. Random Forest chosen over XGBoost: identical accuracy, simpler to deploy.

*(Note: The live monitoring dashboard reports MAPE 19.1% and R² 0.887. This is because the dashboard uses strict 5-fold CV on the full dataset, while the numbers above reflect the notebook's initial holdout test split.)*

## 5. Key Findings

1. **Data quality mattered far more than model choice.** Removing scam ads improved every model by ~10 pp MAPE. Switching from linear to tree-based models gained only ~5 pp.
2. **Strongest price signals:** `display_height_px` (r = 0.51, a flagship-class proxy), `ram_capacity` (0.44), `storage_gb` (0.41), `release_year` (0.35).
3. **Geography has almost no linear signal** (lat/long correlations ~0.02).
4. **`pta_approved` correlates negatively (−0.16)** — a confounding artefact of brand/age, not a causal effect. Within a fixed model cohort, PTA approval is still positively priced.
5. **Engineered `mah_per_inches`** (r = −0.20) captures phone tier better than either input alone.


## 6. System Architecture & MLOps

The system is fully automated and observed, moving beyond a static notebook to a production-ready pipeline:

```
Scraper → Preprocessing → Training + Quality Gate → JSON Export → Frontend (GitHub Pages)
```


### 6.1 Automated Retraining & Quality Gates
A **GitHub Actions workflow** retrains the model every Sunday at 00:00 UTC. Before promotion, two quality gates run to prevent silent regressions:
- **Prediction-sanity gate:** Rejects models that output `NaN`, negative values, or absurdly out-of-range predictions.
- **Regression gate:** Rejects models whose MAPE/RMSE regress by >10% vs. the last accepted champion, or whose R² falls below 0.40.

A failed gate halts the workflow, leaving the production model untouched and the history log un-appended, ensuring the baseline never drifts downward on a bad week.

### 6.2 Live Monitoring Dashboard
- **Dashboard URL:** [https://maaz-b.github.io/smartphone-resale-price-predictor/admin-monitoring](https://maaz-b.github.io/smartphone-resale-price-predictor/admin-monitoring)
- The training pipeline exports key metrics, residual distributions, and feature importances to static JSON files.
- The React frontend fetches these files to render real-time charts (KPI cards, Prediction vs. Actual scatter, Error by Price Band, Residual Histogram, and Feature Importance).


A **GitHub Actions workflow** retrains the model every Sunday. Before promotion, two quality gates run:

- **Prediction-sanity gate:** rejects `NaN`, negative, or absurdly out-of-range predictions
- **Regression gate:** rejects models whose MAPE/RMSE regress >10% vs. the last accepted champion, or whose R² falls below 0.40

A failed gate leaves the production model untouched and the history log un-appended, so the baseline never drifts downward on a bad week.

**Live frontend:** https://maaz-b.github.io/smartphone-resale-price-predictor/

## 7. Limitations

- **Asking price, not transaction price.** OLX removes sold listings, so training data over-represents unsold (overpriced) phones. Likely upward bias of 3–8% vs. true market value.
- **Single scrape.** Prices drift with exchange rate and new launches; weekly retraining handles model staleness but not this selection bias.
- **`battery_health` unobserved** (72% missing) — the single most informative used-phone signal was unusable.
- **Accuracy varies by tier.** 18.9% overall MAPE masks much better accuracy on flagship models and much worse on rare or budget devices.
- **No image data.** Physical condition is only captured coarsely (`used` / `new` / `open-box`).

## 8. Reproducibility

```bash
git clone https://github.com/maaz-b/smartphone-resale-price-predictor.git
cd smartphone-resale-price-predictor
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
jupyter notebook price_predictor_olx.ipynb
```

Requires Python 3.12+, scikit-learn ≥ 1.3 (for TargetEncoder). All randomness seeded with random_state=42 — re-running end-to-end reproduces the reported metrics.

