# 🌾 AgroNex – Smart Farming Dashboard

AgroNex is a smart farming web app for crop monitoring, weather insights, disease detection, market prices, yield prediction, and an AI farming assistant.

## Architecture

| Layer | Stack | Purpose |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS | Farmer-facing UI, chat, dashboard, weather, disease scan, logbook |
| Node server | Express, Node.js | App API, security, CORS, rate limiting, chat orchestration, disease proxy |
| ML backend | Python, Flask, Gunicorn, PyTorch | Crop disease inference API hosted on Hugging Face Spaces |
| Data/auth | Firebase Auth, Firestore | User accounts, settings, chat threads, app data |

## Core features

- Real-time weather and irrigation guidance
- Crop disease detection with image upload
- AI farming assistant with streaming replies
- Multi-turn chat memory and named chat threads
- Illustrative yield estimates from a static crop table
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
- `POST /disease` and `POST /disease/predict` - image proxy to the ML backend

All four chat and disease routes require `Authorization: Bearer <Firebase ID token>`. The API checks Google's public signing keys and the Firebase project used by the web app. The browser sends this token to the configured application backend. Configure that URL as a trusted HTTPS origin in production.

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
| `ML_SERVICE_URL` | ML backend URL for `/disease` proxying |
| `ML_SERVICE_TOKEN` | Server-to-server secret shared with the Space, sent only to the trusted ML endpoint |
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

### ML backend

| Variable | Purpose |
| --- | --- |
| `MODEL_PATH` | Path to `best_model.pth` |
| `PORT` | Space port (default `7860`) |
| `TTA_STEPS` | Test-time augmentation count |
| `MAX_IMG_MB` | Max upload size |
| `ALLOWED_ORIGIN` | Allowed frontend origin |
| `ML_SERVICE_TOKEN` | Same secret as the Node proxy. The service requires it by default. |

## Firebase security rules

`firestore.rules` is intentionally kept out of Git. The client requires matching private rules for batched replies (`lastReplyId`) and the `deleting` flag. Verify the exact file in the local emulators and coordinate its rollout with the client. See [the release checks and rollback procedure](AUDIT.md). For an approved release with the target project explicitly selected:

```bash
firebase deploy --only firestore:rules --config firebase.local.json --project "${FIREBASE_PROJECT_ID:?Set the approved Firebase project ID}"
```

Do not commit service-account JSON, `.env` files, or private security rules. The Firebase web config values (API key, project ID, etc.) are public identifiers by design; restrict the API key in Google Cloud Console (HTTP referrers and Firebase APIs) and rely on the deployed Firestore rules for access control.

## Local development

The default web build connects to hosted Firebase. Use the [isolated emulator tests](AUDIT.md#local-verification) for disposable test accounts and writes. These run separately from the API tests because the API requires signed Firebase tokens. Use a clean checkout without hosted credentials for testing.

```bash
# Use Node 24. Start the frontend and server in separate terminals.
cd client
npm ci
npm run dev

# Second terminal, starting from repository root
cd server
npm ci
npm start
```

## Disease detection flow

The app supports both patterns:

1. Frontend calls the Hugging Face Space directly using `VITE_DISEASE_API_URL`
2. Node server proxies requests through `POST /disease` using `ML_SERVICE_URL`

Use the Node proxy with the updated Space. Direct calls are for legacy providers with independent access controls; they bypass Node authentication and limits and cannot supply the new Space secret. Deploy the proxy-compatible client before requiring the token at the Space. See [the staging verification](AUDIT.md#local-staging-verification) for test results and rollout restrictions.

## AI chat flow

The assistant uses multi-turn chat history, markdown rendering, and streaming output. The UI stores named threads per signed-in user in Firestore and can resume conversations after refresh.

## Deployment notes

- Node server is responsible for the main app API.
- The crop disease model is hosted separately on Hugging Face Spaces to avoid memory pressure on Render.
- Keep secrets out of source control; set them in your hosting dashboards or local `.env` files.
