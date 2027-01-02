# 🌾 AgroNex – Smart Farming Dashboard

AgroNex is a smart farming web app for crop monitoring, weather insights, disease detection, market prices, yield prediction, and an AI farming assistant.

## Architecture

| Layer | Stack | Purpose |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS | Farmer-facing UI, chat, dashboard, weather, disease scan, yield prediction, logbook |
| Node server | Express, Node.js | App API, security, CORS, rate limiting, chat orchestration, disease and yield proxies |
| ML backend (disease) | Python, Flask, Gunicorn, PyTorch | Crop disease inference API hosted on a Hugging Face Space (`CropDiseaseDetection/`) |
| ML backend (yield) | Python, FastAPI, Gradio, LightGBM, scikit-learn | Standalone yield inference API hosted on a Hugging Face Space (`YieldPrediction/`) |
| Data/auth | Firebase Auth, Firestore | User accounts, settings, chat threads, app data |

## Core features

- Real-time weather and irrigation guidance
- Crop disease detection with image upload
- AI farming assistant with streaming replies
- Multi-turn chat memory and named chat threads
- Location-specific yield prediction with 90% intervals, harvest totals, and heuristic stress watch flags (live NASA POWER weather)
- Market price tracking
- Community posts and farm logbook
- Per-user settings, privacy controls, and export/delete tools

## Backend overview

### Node server

The Node/Express server handles the main application backend:

- `GET /health` - server health check
- `POST /chat` - AI assistant response
- `POST /chat/stream` - streaming AI assistant response
- `POST /weather` - weather data pipeline
- `GET /alerts` - farm alert generation
- `GET /market-prices` - local market data proxy
- `POST /disease` and `POST /disease/predict` - image proxy to the disease ML backend
- `GET /yield/options` - crop, season, state and district options from the yield Space (cached for one hour)
- `POST /yield/predict` (alias `POST /yield`) - explicit-location yield prediction proxy to the yield Space

All chat, disease and yield routes require `Authorization: Bearer <Firebase ID token>`. The API checks Google's public signing keys and the Firebase project used by the web app. The browser sends this token to the configured application backend. Configure that URL as a trusted HTTPS origin in production.

It also provides:

- CORS protection
- Helmet security headers
- global rate limiting
- stricter AI route rate limiting

### AI assistant

The chat service now uses GitHub Models through:

- `@azure-rest/ai-inference`
- `@azure/core-auth`
- `GITHUB_TOKEN`

Model flow:

1. Try `openai/gpt-4o-mini`
2. Fall back to `openai/gpt-4o` before any reply text is sent

The assistant supports:

- structured conversation history
- markdown-formatted replies
- streaming token delivery over SSE

### ML backend

The crop disease model is deployed as a Hugging Face Docker Space and runs a Flask app behind Gunicorn.

## ML architecture

### 1) Input and validation
- Receives a leaf image through `multipart/form-data` (`image` field).
- Validates JPEG/PNG files with Pillow before RGB conversion and limits decoded images to 16 million pixels.
- Enforces a max image size with `MAX_IMG_MB`.

### 2) Preprocessing
- Resizes images to the checkpoint image size (default `300x300`).
- Normalizes using ImageNet mean/std.
- Converts to tensors with `ToTensorV2`.
- Uses test-time augmentation (TTA) to improve robustness on small CPU deployments.

### 3) Model architecture
- Backbone: `tf_efficientnetv2_s` via `timm`.
- Head: custom MLP classifier:
  - `Linear -> BatchNorm -> SiLU -> Dropout`
  - `Linear -> BatchNorm -> SiLU -> Dropout`
  - final classification layer for all disease classes
- Checkpoint stores the class list and config metadata.
- The current checkpoint covers 15 classes across rice, cotton, sugarcane, and healthy variants.

### 4) Inference flow
- Runs on CPU with a single worker/thread for memory safety.
- Uses a thread lock so concurrent requests do not collide during Grad-CAM generation.
- Runs multiple TTA passes, averages probabilities, and returns top-5 predictions.
- Maps the winning label to disease metadata (`severity`, `details`, `preventive`).

### 5) Explainability
- Grad-CAM is generated from the last available convolution layer.
- The output is returned as a base64 PNG for UI display.

### 6) Output schema
- predicted label
- confidence score
- crop and disease name
- severity metadata
- preventive advice
- top-5 predictions
- Grad-CAM preview when available

### 7) Deployment shape
- Packaged as a Hugging Face Docker Space.
- Served by Gunicorn on port `7860`.
- Uses `best_model.pth` as the checkpoint artifact.

**Endpoints**

- `GET /health`
- `POST /predict`

**Request format**

`multipart/form-data` with an `image` field. The updated Space expects `X-ML-Token` from the Node proxy. Keep this service credential off the frontend.

The model returns:

- predicted label
- confidence score
- crop and disease name
- severity metadata
- preventive advice
- top-5 predictions
- Grad-CAM preview when available

## Yield prediction

Yield prediction runs in its own Hugging Face Space ([`sriganesh712/yield-prediction`](https://huggingface.co/spaces/sriganesh712/yield-prediction), source in `YieldPrediction/`), separate from `CropDiseaseDetection` so each model keeps its own dependency pins (yield uses NumPy 2, pandas 3, scikit-learn 1.9 and LightGBM 4.7; disease pins NumPy 1.26). The Space uses the **Gradio SDK on ZeroGPU hardware** because Hugging Face now requires PRO to create Docker or Gradio Spaces on free CPU hardware; inference itself is CPU-only, never calls `spaces.GPU` and uses no ZeroGPU quota. FastAPI serves the JSON endpoints and a read-only Gradio dashboard (no prediction form) is mounted at `/`.

- **Models:** two gradient-boosted regressors (LightGBM for `pre_sowing`, HistGradientBoosting for `in_season`) trained on cleaned DES district-season yield labels from 1998–2010 and backtested on 2012–2014. The model is not trained on current-season labels.
- **Leakage safety:** history features only use label years before the target year (`year < target year`); target-year labels are excluded before computing baselines and rolling statistics.
- **Explicit location only:** `state` + `district` from the crosswalk (33 states/UTs, 652 districts), or `latitude` + `longitude` inside India (lat 6–38, lon 67–98). There are no default or fallback coordinates.
- **Crops:** Rice, Wheat, Maize (`Corn`), Tomato, Onion, Potato, Cotton (`Cotton(lint)`), Sugarcane. `Paddy` is intentionally not merged with Rice and returns `422 unsupported_crop_alias`.
- **Weather:** NASA POWER daily data is fetched live at inference time and cached in the Space (~6–10 s for a cold request). Uvicorn runs one process with a lock so inference and cache writes are serialized; the Flask + Gunicorn adapter remains as the Docker fallback.
- **Outputs:** point yield (q/ha), 90% crop-conditional split-conformal interval, prior-year historical baseline comparison, optional total harvest and interval when `area_ha` is supplied, heuristic low-yield risk, rule-based weather stress watch flags, indicative harvest window, and provenance/warnings.
- **Revenue:** `gross_revenue` is always `null` in the app. The Node proxy whitelists only `mode, crop, season, year, state, district, latitude, longitude, area_ha`, so `market_price_inr_per_quintal` and any other client-supplied price are dropped and revenue is never computed from browser input.

**Space endpoints** (`X-ML-Token` required for `/options` and `/predict`; `/health` is public):

- `GET /health` - `200` only when artifacts are loaded and `ML_SERVICE_TOKEN` is configured; `503` otherwise
- `GET /options` - crops, seasons, per-crop seasons, states, districts, year bounds, harvest durations, stress flag names, caveat
- `POST /predict` - JSON: `mode` (`pre_sowing` | `in_season`), `crop`, `season`, `year` (1998–2100), `state`, and `district` or `latitude` + `longitude`; optional `area_ha` (> 0). Returns `model`, `resolved_request`, `prediction`, `uncertainty`, `provenance`.

**App proxy routes** (require a Firebase ID token; 16 KB body cap; AI rate limit):

- `GET /yield/options` - cached for one hour per Node process; concurrent cache misses share one upstream request.
- `POST /yield/predict` (and `POST /yield`) - rejects requests without an explicit location before calling the Space; each upstream attempt has a 40 s timeout with one retry on 5xx/timeout/network errors. Validation errors (`400`, `404 location_not_found`, `422`) are forwarded with their messages; upstream auth failures, rate limits and 5xx errors are masked.

**Caveats:** intervals are empirical crop-conditional ranges, low-yield risk is a calibration-residual heuristic, and stress flags and harvest windows are transparent rule-based aids, not field-validated probabilities or guarantees.

## Tech stack

### Frontend
- React
- TypeScript
- Vite
- Tailwind CSS
- Framer Motion
- Firebase Auth / Firestore

### Node backend
- Express
- Helmet
- CORS
- express-rate-limit
- GitHub Models inference client

### ML backend
- Flask
- Gunicorn
- PyTorch
- timm
- albumentations
- OpenCV

### Yield backend
- Gradio, FastAPI and Uvicorn (Flask and Gunicorn for Docker)
- LightGBM
- scikit-learn
- pandas / NumPy
- NASA POWER daily weather API

## Environment variables

### Frontend (`client/`)

| Variable | Purpose |
| --- | --- |
| `VITE_BACKEND_URL` | Node server base URL |
| `VITE_DISEASE_API_URL` | Optional direct ML base URL. Leave unset for the authenticated Node proxy. |
| `VITE_USE_EMULATORS` | Set to `true` only for local demo builds. Never deploy those bundles. |

### Node server

| Variable | Purpose |
| --- | --- |
| `GITHUB_TOKEN` | GitHub Models token for chat |
| `GITHUB_MODELS_ENDPOINT` | GitHub Models endpoint (`https://models.github.ai/inference`) |
| `ALLOWED_ORIGINS` | Comma-separated CORS origins |
| `ML_SERVICE_URL` | Disease ML backend URL for `/disease` proxying |
| `ML_SERVICE_TOKEN` | Server-to-server secret shared with the disease Space, sent only to the trusted ML endpoint |
| `YIELD_SERVICE_URL` | Base URL of the standalone yield Space (HTTPS required outside loopback) |
| `YIELD_SERVICE_TOKEN` | Server-to-server secret sent as `X-ML-Token` to the yield Space; must match the Space's `ML_SERVICE_TOKEN` |
| `DATA_GOV_API_KEY` | Server-side data.gov.in key for local market prices; set it separately on Vercel for production |
| `NODE_ENV` | Production/runtime mode |
| `HOST`, `PORT` | Bind address and port (defaults: `0.0.0.0`, `5000`) |
| `TRUST_PROXY` | Set to `1` only behind one trusted proxy. Render enables this automatically. |
| `TOMORROW_KEY` | Optional UV data |
| `REDIS_URL` | Optional shared cache; use TLS in hosted environments |

The browser always calls `/api/market-prices` on the frontend origin. In production,
the Vercel Function runs in `bom1` (Mumbai) and requires `DATA_GOV_API_KEY` in the
Vercel **Production** environment. Redeploy Vercel after adding or changing the
key. Do not prefix it with `VITE_` or set it on Render for the frontend.
Vite dev and preview proxy the same path to the local Node server on port 5000.

### ML backend (disease Space)

| Variable | Purpose |
| --- | --- |
| `MODEL_PATH` | Path to `best_model.pth` |
| `PORT` | Space port (default `7860`) |
| `TTA_STEPS` | Test-time augmentation count |
| `MAX_IMG_MB` | Max upload size |
| `ALLOWED_ORIGIN` | Allowed frontend origin |
| `ML_SERVICE_TOKEN` | Same secret as the Node proxy. The service requires it by default. |

### Yield Space (`YieldPrediction/`)

| Variable | Purpose |
| --- | --- |
| `ML_SERVICE_TOKEN` | Same value as the Node `YIELD_SERVICE_TOKEN`; required by default |
| `REQUIRE_ML_TOKEN` | Set to `false` only for local offline development; never in deployment |
| `GRADIO_SERVER_NAME`, `GRADIO_SERVER_PORT` | Bind address and port for `app.py` (defaults: `0.0.0.0`, `PORT` or `7860`) |
| `ARTIFACT_DIR` | Runtime artifact directory (defaults to `artifacts/` in the Space) |
| `AGRONEX_WEATHER_CACHE` | NASA POWER cache directory (defaults to `cache/weather` in the Space) |
| `MAX_REQUEST_KB` | Max request body in KB (default `16`) |
| `ALLOWED_ORIGIN` | CORS origin (default `*`; the Space is called server-to-server) |

## Firebase security rules

`firestore.rules` is intentionally kept out of Git. The client requires matching private rules for batched replies (`lastReplyId`) and the `deleting` flag. Verify the exact file in the local emulators and coordinate its rollout with the client. See [the release checks and rollback procedure](AUDIT.md). For an approved release with the target project explicitly selected:

```bash
firebase deploy --only firestore:rules --config firebase.local.json --project "${FIREBASE_PROJECT_ID:?Set the approved Firebase project ID}"
```

Do not commit service-account JSON, `.env` files, or private security rules. The Firebase web config values (API key, project ID, etc.) are public identifiers by design; restrict the API key in Google Cloud Console (HTTP referrers and Firebase APIs) and rely on the deployed Firestore rules for access control.

## Local development

Use Node 24. In a fresh checkout, run `npm ci --prefix server` and `npm ci --prefix client` once from the repository root. For normal use, the local web app connects to hosted Firebase. Sign in with your own account. For disposable accounts use the Playwright instructions below.

### Run the app with the deployed yield model

Set `VITE_BACKEND_URL=http://localhost:5000` in `client/.env`. In `server/.env`, set `YIELD_SERVICE_URL=https://sriganesh712-yield-prediction.hf.space` and `YIELD_SERVICE_TOKEN` to the yield Space's `ML_SERVICE_TOKEN`. Keep the secret on the server. Other integrations use the separate settings listed above.

```powershell
# Terminal 1, from the repository root
$env:HOST = '127.0.0.1'
npm start --prefix server

# Terminal 2, from the repository root
npm run dev --prefix client
```

Open http://localhost:5173 and go to **Yield Prediction**. Select **In-season → Rice → Kharif**, enter **2013**, select **Tamil Nadu → THANJAVUR**, enter **100** hectares and click **Predict yield**. The historical example displays **29.1 q/ha**, a **17.0–50.0 q/ha** 90% interval and **291.5 tonnes**. The form caps the year by the last completed weather window for the selected mode and season. NASA POWER can take additional time to publish observations.

### Use the local yield model in the app

The separately maintained `YieldPrediction/` source and verified artifacts must be present. Use a Python 3.12 or 3.13 environment with `YieldPrediction/requirements.txt` installed. Keep it separate from the disease model's Python environment.

Start a third PowerShell terminal at the repository root. Set `ML_SERVICE_TOKEN` in **this terminal only** to a fresh local secret, then run:

```powershell
cd YieldPrediction
$env:GRADIO_SERVER_NAME = '127.0.0.1'
$env:GRADIO_SERVER_PORT = '7863'
py -3.13 -B app.py
```

Check http://127.0.0.1:7863/health. In the **Node terminal**, set `YIELD_SERVICE_TOKEN` to that same local secret and `$env:YIELD_SERVICE_URL = 'http://127.0.0.1:7863'` before starting or restarting Express. Leave the Node disease service variables alone. The browser still uses port 5000. Normal sign-in uses hosted Firebase, and uncached weather requires NASA POWER access.

### Run Playwright with isolated accounts

Prerequisites: Node 24, Java 21+ on `PATH` (tested with Java 25), the private `firestore.rules` beside `firebase.local.json`, and Playwright Chromium. To install the browser, run `npx.cmd playwright install --only-shell chromium` from `client/` once. The Firebase CLI may download the emulator on first use.

From the **repository root** in PowerShell:

```powershell
npx.cmd --yes firebase-tools@16.0.1 emulators:exec --project demo-agronex --config firebase.local.json --only "auth,firestore" "node client/test/browser.mjs"
```

If both `demo-agronex` emulators are already running on 9099 and 8080, just run `node client/test/browser.mjs`. The test builds an isolated client in `client/node_modules/.cache/browser-test`, uses port 4173, and checks signup, navigation, yield option recovery, validation, edits during prediction, result visibility and mobile layout. API responses are fixtures by default. Set `REVIEW_DIR` to an absolute folder for screenshots.

**With real local yield inference:** use the Python environment and artifacts described above. Before running either test command, set `YIELD_TEST_PYTHON` to the full path of that environment's Python executable, for example:

```powershell
$env:YIELD_TEST_PYTHON = py -3.13 -c "import sys; print(sys.executable)"
```

This starts the local Gradio/FastAPI app on a free loopback port and Express on 5077. It exercises the district example and a pre-sowing coordinate request (10.78°N, 79.24°E). The first run needs internet for NASA POWER; subsequent runs may use the weather cache. Only the test process uses signed fixtures in place of unsigned emulator tokens and a temporary service secret. Other providers stay simulated. Remove the setting with `Remove-Item Env:YIELD_TEST_PYTHON` to return to fixture-only tests.

## Disease detection flow

The app supports both patterns:

1. Frontend calls the Hugging Face Space directly using `VITE_DISEASE_API_URL`
2. Node server proxies requests through `POST /disease` using `ML_SERVICE_URL`

Use the Node proxy with the updated Space. Direct calls are for legacy providers with independent access controls; they bypass Node authentication and limits and cannot supply the new Space secret. Deploy the proxy-compatible client before requiring the token at the Space. See [the staging verification](AUDIT.md#local-staging-verification) for test results and rollout restrictions.

## Yield prediction flow

The Yield Prediction view never calls the Space directly:

1. The signed-in browser calls `GET /yield/options` on the Node server (via `VITE_BACKEND_URL`) to populate crop, season, state and district selects. If the options call fails, coordinates mode still works with the basic lists embedded in the UI.
2. On submit, the browser calls `POST /yield/predict` with the explicit request fields. The Node server enforces Firebase auth, the AI rate limit, a 16 KB body cap, the explicit-location rule and the field whitelist, then forwards the request to `${YIELD_SERVICE_URL}/predict` with `X-ML-Token`.
3. The Space validates the request, fetches live NASA POWER weather, builds time-aware history features, runs the mode's model and returns the prediction with its 90% interval and provenance. The UI renders the interval chart, baseline comparison, harvest total (when area is supplied), heuristic low-yield risk, stress watch flags, indicative harvest window and warnings.

Static illustrative yields and the old `getYieldPrediction` helper were removed from `client/src/services/cropDataService.ts`.

## AI chat flow

The assistant uses multi-turn chat history, markdown rendering, and streaming output. The UI stores named threads per signed-in user in Firestore and can resume conversations after refresh.

## Deployment notes

- Node server is responsible for the main app API.
- The crop disease model is hosted separately on Hugging Face Spaces to avoid memory pressure on Render.
- The yield model is deployed at `https://sriganesh712-yield-prediction.hf.space` as a public Hugging Face **Gradio SDK** Space (`sdk: gradio`, `sdk_version: 6.34.0`, `python_version: "3.12"`, `app_file: app.py`, hardware `zero-a10g`) built from `YieldPrediction/`. The `ML_SERVICE_TOKEN` secret is set to the same value as the Node server's `YIELD_SERVICE_TOKEN`. Set Render's `YIELD_SERVICE_URL` to `https://sriganesh712-yield-prediction.hf.space` and `YIELD_SERVICE_TOKEN` to the same secret, then redeploy Render. No new Vercel variables are required.
- `app.py` serves the FastAPI JSON API plus the read-only Gradio dashboard and verifies all 12 runtime artifacts against `artifacts.sha256` at startup (a mismatch refuses model loading and `/health` returns `503`). `YieldPrediction/Dockerfile` and `gunicorn.conf.py` remain for Docker-capable hosts as a fallback. Runtime prediction tests require outbound access to NASA POWER.
- Revenue is not shown in the yield UI. `gross_revenue` remains `null` until a verified server-side price flow supplies a price (never a browser-supplied one).
- Keep secrets out of source control; set them in your hosting dashboards or local `.env` files.
