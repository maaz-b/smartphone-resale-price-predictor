# Smartphone Resale Price Predictor (Pakistan, OLX)

Used phone prices in Pakistan are all over the place. Two listings for the same model can sit tens of thousands of rupees apart depending on PTA approval, JV status, repairs, and general wear. On top of that, a big chunk of classifieds listings aren't real offers: placeholder prices, installment bait, and outright scams. Sellers guess, buyers don't trust the numbers, and nobody has a fair reference.

This project is an end-to-end fix. It scrapes OLX Pakistan, strips out the junk, enriches each listing with real hardware specs, retrains a model, and deploys it, all automatically. Enter a phone's specs and condition, and it predicts an asking price in PKR plus a ±7% bargaining range, so you get a realistic negotiation window instead of one rigid number.

[![Live Demo](https://img.shields.io/badge/Live_Predictor-gh--pages-blue?style=flat-square)](https://maaz-b.github.io/smartphone-resale-price-predictor/)
[![Monitoring Dashboard](https://img.shields.io/badge/Monitoring_Dashboard-Live-success?style=flat-square)](https://maaz-b.github.io/smartphone-resale-price-predictor/admin-monitoring)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![scikit-learn](https://img.shields.io/badge/scikit--learn-1.3+-F7931E?style=flat-square&logo=scikit-learn&logoColor=white)](https://scikit-learn.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-API-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-Frontend-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Docker](https://img.shields.io/badge/Docker-Container-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-Weekly_Retrain-2088FF?style=flat-square&logo=githubactions&logoColor=white)](https://github.com/features/actions)
![Model](https://img.shields.io/badge/Model-Random_Forest-228B22?style=flat-square)
![MAPE](https://img.shields.io/badge/MAPE-18.9%25-informational?style=flat-square)
![R2](https://img.shields.io/badge/R%C2%B2-0.892-informational?style=flat-square)

**Live predictor:** https://maaz-b.github.io/smartphone-resale-price-predictor/
**Monitoring dashboard:** https://maaz-b.github.io/smartphone-resale-price-predictor/admin-monitoring

---

## The dataset is never static

There is no fixed CSV this project was trained on once and forgotten. **The dataset is scraped fresh from OLX every time the pipeline runs.** Every Sunday a scheduled job scrapes new listings, cleans them, retrains the model, and redeploys. The scraper also discards any raw file older than 24 hours, so stale listings never leak into a new run.

That's why scraping and cleaning get so much attention here. Prices drift with exchange rates and new launches, and scam patterns change week to week. A one-off scrape would go stale fast, and a manual cleaning step would let bad data through the moment nobody was watching.

The row counts in the Results section (9,560 raw, 5,623 cleaned) come from the **initial experimentation snapshot**, which we used to design the cleaning rules and pick the model. Live runs produce different numbers every time.

```
Scraper → Normalizer → Spec Joiner → Cleaner + Scam Filter → Training + Quality Gates → Export → Deploy
   ↑                                                                                             │
   └──────────────────────────── weekly GitHub Actions schedule ─────────────────────────────────┘
```

---

## Methodology

### Scraping (`src/scrapper/olx_scrapper.py`)

The scraper pulls smartphone listings from OLX Pakistan's search endpoint in batches, dropping obvious spam and absurd prices as it goes. Besides structured fields (make, model, condition, PTA status, city, coordinates, timestamp, price), it uses regular expressions on titles and descriptions to extract battery health, cycle count, storage (TB converted to GB), JV/Gevey status (`is_jv`), and prior repairs (`hardware_repaired`). If a run is interrupted and the raw file is under 24 hours old, it resumes where it stopped.

### Anonymizing and normalizing (`src/scrapper/data_normalizer.py`)

Listing IDs are hashed with a salted SHA-256 digest (16 characters), timestamps become UTC dates, and coordinates are rounded to four decimals so no one's home is pinpointed. Text categories are standardized, extreme prices are filtered, and raw titles and descriptions are dropped before anything downstream sees them.

### Spec enrichment (`src/scrapper/spec_joiner.py`)

Listings often leave out specs or name models inconsistently. We build a lookup key from `make` + `model` (stripping notes like `5G`, `4G`, `LTE`) and match it against our spec catalog, exact key first, then token-sort fuzzy matching with `rapidfuzz`. Matched rows gain chipset, RAM, battery capacity, display size and resolution, camera megapixels, release year, and OS family.

### Cleaning and scam detection (`src/preprocessing/cleaner.py`)

This is the most important stage in the project. In the initial experiments, removing bad listings improved **every** model by about 10 points of MAPE, double what switching from linear to tree-based models gained.

**Structural cleaning:** core specs must be present, `ram_capacity` is parsed into integers (`"12/16GB"` works too), `os_family` collapses to `ios` or `android`, and categories with fewer than 20 rows go into `Other`.

**Scam and installment-trap filtering**, rerun on every fresh scrape:

- **Placeholder prices** such as 99999 or 12345
- **Installment and scam listings**, where the shown price is bait rather than the phone's real cost
- **Impossible RAM and price combinations**, like a high-RAM flagship priced as a budget phone
- **Apple price floors**, since a far-too-cheap iPhone is almost never genuine
- **Cohort outliers:** anything outside 0.28× to 3.5× of the median for its make and age group

The age cohort is computed from listing date and release year instead of hard-coded cutoffs, so the filter keeps working as new phones launch. It removed 8.8% of rows (546) in the initial dataset.

**Feature engineering:** `device_age` (listing date minus release date, r = −0.35 with price) and `mah_per_inches` (battery ÷ screen size, r = −0.20).

### Modeling (`src/training/train.py`)

Prices are right-skewed, so the model predicts `log1p(price_pkr)` and converts back with `expm1`. Preprocessing is a `ColumnTransformer`: median imputation and scaling for numeric features, one-hot encoding for `os_family`, `condition`, and `make`, and target encoding (with an inner K-fold to avoid leakage) for `city` and `chipset`.

The final model is a `RandomForestRegressor` (`n_estimators=500`, `max_depth=16`, `max_features=0.6`, `min_samples_split=5`, `min_samples_leaf=2`, `random_state=42`). Before saving `models/latest_model.joblib`, the script runs 5-fold cross-validation and appends the metrics and a timestamp to `models/model_performance_history.csv`.

---

## Process

Nobody runs any of this by hand. A GitHub Actions workflow (`.github/workflows/retrain.yml`) fires every Sunday at 00:00 UTC, and can also be started manually. Each run scrapes, normalizes, enriches, cleans, retrains, checks quality, and commits the new model and metrics back to the repo.

### Quality gates

Fresh data every week means a bad scrape is always possible, so a new model must pass two checks before replacing the old one:

- **Prediction-sanity gate:** rejects `NaN`, negative, or wildly out-of-range predictions.
- **Regression gate:** rejects models whose MAPE or RMSE got more than 10% worse than the last accepted model, or whose R² falls below 0.40.

If a gate fails, the workflow stops. The production model and history log stay untouched, so one bad week can't drag the baseline down.

### Monitoring dashboard

Training exports metrics, residual distributions, and feature importances as static JSON. The React frontend turns that into KPI cards, a predicted-vs-actual scatter, error by price band, a residual histogram, and feature importances. It's how we watch for drift as the data changes.

### API and hosting

A FastAPI backend loads the model at startup and serves:

- `GET /health` for service and model readiness
- `POST /predict` returning `asking_price`, `bargaining_range`, and `currency` (rounded to the nearest 100 PKR)
- `POST /feedback/satisfaction` to log whether predictions were useful
- `GET /admin/satisfaction` and `GET /admin/model-performance` for the admin charts

A `Dockerfile` runs it as a non-root user on `$PORT` (default 10000), which suits hosts like Render. The frontend is served from GitHub Pages.

---

## Results

Everything here comes from the first experiment, run in a notebook on a single scrape.

| Property       | Initial snapshot                |
| -------------- | ------------------------------- |
| Raw listings   | 9,560 (27 columns)              |
| After cleaning | 5,623                           |
| Coverage       | 135+ cities, ~450 device models |

`battery_health` (72% missing), `cycle_count` (97%), and `charging_watts` (73%) were dropped as too sparse to impute honestly.

### Model comparison

We benchmarked Linear, Ridge, Lasso, LassoCV, ElasticNetCV, Decision Tree, Random Forest, LightGBM, CatBoost, and XGBoost under 5-fold CV, then ran GridSearchCV on Random Forest (144 combinations) and XGBoost (192).

| Model                     | CV MAPE, raw data | CV MAPE, after scam removal |
| ------------------------- | ----------------: | --------------------------: |
| Linear Regression         |             37.6% |                       24.7% |
| Ridge                     |             37.6% |                       24.7% |
| Decision Tree             |             37.3% |                       25.1% |
| Random Forest             |             30.5% |                       19.9% |
| CatBoost                  |             29.7% |                       20.0% |
| XGBoost                   |             31.6% |                       20.2% |
| **Random Forest (tuned)** |               n/a |                   **19.5%** |
| XGBoost (tuned)           |               n/a |                       19.4% |

Every model improves a lot once scam listings are gone, which is the clearest proof that cleaning matters more than algorithm choice. Tuned Random Forest and XGBoost tied, so we shipped Random Forest because it's simpler to deploy. (Lasso with default `α=1` collapsed to a constant prediction; `LassoCV` fixed it.)

### Hold-out test (tuned Random Forest)

|        MAE |       RMSE |      MAPE |        R² | R² (log) |
| ---------: | ---------: | --------: | --------: | -------: |
| PKR 18,327 | PKR 30,755 | **18.9%** | **0.892** |    0.907 |

Test MAPE (18.9%) matches CV (19.5%), so there's no sign of overfitting. The live dashboard reports slightly different figures (MAPE 19.1%, R² 0.887) because it runs 5-fold CV over the full, freshly scraped dataset rather than the notebook's original split, and it will keep shifting a little as the data does.

### Key findings

1. **Data quality beat model choice:** scam removal gained about 10 points of MAPE, versus about 5 for moving to tree-based models.
2. **Strongest price signals:** `display_height_px` (r = 0.51, a flagship-class proxy), `ram_capacity` (0.44), `storage_gb` (0.41), `release_year` (0.35).
3. **Location barely matters linearly** (lat/long correlation around 0.02).
4. **PTA approval looks negatively correlated (−0.16), but that's an artifact** of brand and age. Within one model, PTA-approved phones still sell for more.
5. **`mah_per_inches` helped,** capturing a phone's tier better than battery or screen size alone.

---

## Limitations

- **Asking prices, not sale prices.** OLX removes sold listings, so the data skews toward unsold, overpriced phones. We'd estimate a 3 to 8% upward bias. Weekly rescraping doesn't fix it.
- **The scam filter is rule-based.** A new kind of bait listing can slip through until someone adds a rule.
- **Battery health is mostly missing,** and it's probably the most useful used-phone signal.
- **Accuracy varies by tier.** The 18.9% overall MAPE hides better results on popular flagships and worse results on rare or budget devices.
- **No photos.** Condition is only `used`, `new`, or `open-box`.

---

## Repository structure

```text
├── .github/workflows/       # Weekly scrape, clean, retrain, and deploy workflow
├── data/
│   ├── olx/                 # Raw, anonymized, augmented, and cleaned OLX datasets
│   └── phone_specs_data/    # Device specification catalog
├── models/                  # latest_model.joblib and the metrics history
├── src/
│   ├── scrapper/            # olx_scrapper.py, data_normalizer.py, spec_joiner.py
│   ├── preprocessing/       # cleaner.py
│   ├── training/            # train.py
│   └── api/                 # FastAPI app and schemas
├── Dockerfile               # Container definition for deployment
└── requirements.txt         # Python dependencies
```

---

## Running it yourself

Needs Python 3.12+ and scikit-learn 1.3+ (for `TargetEncoder`). Everything is seeded with `random_state=42`. The scraper pulls today's listings, so your numbers will differ from the initial experiment; re-running the notebook on its saved snapshot reproduces those.

```bash
git clone https://github.com/maaz-b/smartphone-resale-price-predictor.git
cd smartphone-resale-price-predictor
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

**Explore the notebook:**

```bash
jupyter notebook price_predictor_olx.ipynb
```

**Run the full pipeline (scrapes fresh data):**

```bash
python -m src.scrapper.olx_scrapper
python -m src.scrapper.data_normalizer
python -m src.scrapper.spec_joiner
python -m src.preprocessing.cleaner
python -m src.training.train
```

**Start the API:**

```bash
uvicorn src.api.app:app --reload --host 0.0.0.0 --port 8000
```
