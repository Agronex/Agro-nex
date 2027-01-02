# AgroNex release handoff · 29 December 2026

**Local GO for release review and authorized staging. Production NO-GO.** The Windows candidate passed 30 Node, 18 Vitest and five Python tests, both browser journeys, private rules, two synthetic restores and 376 mixed requests plus 20 serial predictions. See [final evidence](AUDIT.md#final-verification) for measurements and limitations. No commits, tags, remote checks, secret changes or deployments were made in this pass. The two `main` heads below are baselines. Neither head alone contains the tested changes.

## Keep these versions together

| Component | Base commit | Local version (SHA-256) |
|---|---|---|
| Web, Vercel function, Node API and tests | `8266b9e670a051bfb12ec3ecd25ddd2b3a90051f` | [104-file manifest](RELEASE.sha256) `213dd462665c9237a8afb9339f70a5a7b09d347145f14524b5036cb3c1eb4d04` |
| Separate `CropDiseaseDetection` repository | `6dae94b52c52fa41e0c22ad2679effaed7229d7a` | `CropDiseaseDetection/RELEASE.sha256` (13 files) `a4f211b837f1dc4541086f18e64f60d70f99c057b0d21c4bccce713d58ea6371` |
| Private Firestore rules | Stored separately | `1c299abc24598415716852daccca16bcc78c6ec384389f94eb5796dd1210a719` |
| `best_model.pth` | ML Git LFS, 84,800,301 bytes | `9286a82e1d18d6ff4f99f6be170fe6ad25c820ac0bb285870c91e2ed01a02cdc` |

The manifests cover the tested working files, including untracked inputs. Each uses sorted repository-relative paths, UTF-8, LF, and raw file hashes. They exclude themselves, this handoff and `AUDIT.md`. The rules are identified by digest only. Verify from the app root in Git Bash with both checkouts and the protected rules available:

```bash
set -eu
sha256sum RELEASE.sha256 CropDiseaseDetection/RELEASE.sha256 firestore.rules
sha256sum --check --quiet RELEASE.sha256
(cd CropDiseaseDetection && sha256sum --check --quiet RELEASE.sha256)
git status --short --branch -uall --ignored=matching
git -C CropDiseaseDetection status --short --branch -uall --ignored=matching
```

Compare the first three digests with the table. Review any differences, including line-ending conversion on another machine. A checksum file cannot detect extra files; review both file lists and retain the five intended deletions. Record the reviewed commits, final image and build digests, rules release ID and secret **versions** after approval. Regenerate and retest changed inputs before promotion.

### Packaging

- **App:** 53 modified, five deleted and 26 new files including this handoff, the audit and manifest. Include the split contexts/providers, Google sign-in, Firebase verifier, `server/config.js`, all source, tests and fixtures, original JPEGs and WebP, both npm manifests and locks, `.github`, Vite, Render, Vercel and Docker configuration. `firebase.local.json` points to private rules; it does not contain them. The obsolete context `.tsx` files and `debounce.ts`, `fetchWithTimeout.ts`, `retryFetch.ts` are removed.
- **ML:** eight modified files plus new `.gitignore`, `test_api.py` and `RELEASE.sha256`. Preserve `.gitattributes`, the LFS object, `api/`, `gunicorn.conf.py`, CPU pins in Dockerfile and `requirements.txt`. Python direct dependencies are pinned; there is no transitive lock or immutable base-image digest. Preserve a scanned Linux image by digest for rollback.
- **Exclude:** `.env*`, private keys, rules, exports, logs, caches, local dependencies, generated builds, editor files, the ignored blueprint and the entire ML checkout from the app repository. Never publish the isolated workspace. Verify access control for ML source, LFS and image storage separately from inference authentication.

## Configuration by owner

Names only. Supply secrets through the relevant provider's secret store.

| Owner | Names and use |
|---|---|
| Vercel build | `VITE_BACKEND_URL`. Keep `VITE_USE_EMULATORS` and `VITE_DISEASE_API_URL` unset for the protected deployment. All `VITE_` options are public. |
| Vercel function | `DATA_GOV_API_KEY` |
| Render | `NODE_ENV`, `PORT`, `ALLOWED_ORIGINS`, `GITHUB_TOKEN`, `ML_SERVICE_URL`, `ML_SERVICE_TOKEN`. Review `RENDER`, `TRUST_PROXY`, `HOST` and optional `GITHUB_MODELS_ENDPOINT`. |
| Optional Node integrations | `TOMORROW_KEY`, `REDIS_URL`; `DATA_GOV_API_KEY`, `DATA_GOV_RESOURCE_ID` for the separate Node market route. Cache overrides: `OPEN_CACHE_MS`, `TMR_CACHE_MS`, `ALERT_CACHE_MS`, `MARKET_CACHE_MS`. |
| Space | `ML_SERVICE_TOKEN` must match Render. Require `REQUIRE_ML_TOKEN`. Review `ALLOWED_ORIGIN`, `PORT`, `MAX_IMG_MB`, `MODEL_PATH`, `TTA_STEPS`, `DEVICE`, `HF_HUB_OFFLINE`, `NO_ALBUMENTATIONS_UPDATE`. |
| Monitoring | `PROD_BACKEND_URL`, `PROD_DISEASE_API_URL`, `PROD_FRONTEND_URL` |

## Approval checklist

1. **Release owner:** hold automatic promotion, review both inventories, secure the private rules and record the last compatible deployment set. Run hosted CI, CodeQL, fresh dependency and image scans. Resolve or formally assess the Pillow advisory. Confirm staging budget and authorization before external calls.
2. **Firebase owner:** provision isolated staging, align `client/src/firebase.ts` with `server/services/firebaseAuth.js` for that project and rebuild. Verify authorized domains, email and Google sign-in, signed-token acceptance, invalid-token rejection, denied reads, logbook, chat privacy and community operations on old and new data. Confirm deployed rules match the reviewed version.
3. **Platform owner:** build on Linux with LFS, check memory limits, time to readiness, termination grace, forced replacement, sustained load and queue saturation. Validate Render CORS and proxy hops, Vercel routing and region, provider quotas and errors, Redis failover if enabled, both chat paths, weather, alerts, market freshness and protected inference. Review labeled samples, confidence and advice with an agronomy reviewer.
4. **Operations:** exercise alert delivery and escalation, agree on recovery time and allowable data loss, restore managed Firestore and Auth data in isolation, reconcile deletions and rehearse rollback. Track latency, saturation, errors, memory, provider spend and data age. Keep images, bearer headers, coordinates and message bodies out of telemetry.
5. **Only after separate approval:** use the [runbook](AUDIT.md#release-runbook--requires-approval-not-executed). Stage the token-capable API, pause affected writes, pair private rules with the proxy-mode client and refresh stale sessions. Verify `lastReplyId` and `deleting` behavior. Switch to the authenticated Space after direct clients are retired. Check 15-class readiness, anonymous denial and an authorized scan before resuming.

**Rollback:** stop affected traffic first. Restore the recorded web, API, rules, Space image/checkpoint and matching secret versions as one compatible set. Keep scans disabled if only a tokenless proxy is available. Verify ownership, replies, cleanup, login and inference before reopening. Never relax authentication to make an older deployment work. Restoring binaries cannot undo data loss.

## Yield prediction addition · 2 January 2027

The counts and deployment state above describe the 29 December handoff. This addition replaces the static yield table with a real, leakage-safe yield predictor. The standalone Hugging Face Space is **deployed and live-verified**; the repository changes are **not committed or pushed**, and the Render service still needs its yield environment variables and a redeploy.

- **New Space source:** `YieldPrediction/` — a standalone public Hugging Face **Gradio SDK** Space (`sriganesh712/yield-prediction`, `sdk: gradio`, `sdk_version: 6.34.0`, Python 3.12, `app_file: app.py`, hardware `zero-a10g`), created via the Gradio SDK because HF now returns `402 Payment Required` for new Docker/Gradio Spaces on free `cpu-basic` (`whoami` is not PRO). `app.py` verifies the 12 runtime artifacts against `artifacts.sha256` at startup, serves the JSON API with FastAPI/Uvicorn on port 7860, and mounts a read-only Gradio dashboard at `/` with no prediction form so inference stays token-gated. Inference is CPU-only (LightGBM/scikit-learn, ~3–6 s live including NASA POWER weather, cached per coordinate/date window); the app never calls `spaces.GPU`. The Flask adapter (`api/app.py`, `Dockerfile`, `gunicorn.conf.py`) remains as the Docker fallback, sharing request handling with FastAPI through `api/api_core.py`. Endpoints: `GET /health` (public readiness), `GET /options` and `POST /predict` (`X-ML-Token`).
- **New Node proxy:** `server/routes/yieldRoutes.js`, mounted at `/yield` behind Firebase auth, the AI rate limiter and a 16 KB JSON cap. `GET /yield/options` is cached for one hour with coalesced misses; `POST /yield/predict` (alias `POST /yield`) whitelists `mode, crop, season, year, state, district, latitude, longitude, area_ha`, rejects missing explicit locations locally, retries once on 5xx/timeout, forwards 400/404/422 messages and masks upstream auth/5xx errors. `server.requestTimeout` stays 70 s (request receipt); the route allows 95 s and graceful shutdown 100 s.
- **New client flow:** `client/src/services/yieldService.ts` and a rewritten `client/src/components/YieldPrediction.tsx` (explicit mode/crop/season/year/state, district lookup or explicit coordinates, optional area, interval chart, baseline, harvest, heuristic risk, stress watch flags, harvest window, provenance and warnings). Static `YIELD_ESTIMATES`/`getYieldPrediction` and the old `YieldPrediction` type were removed. `gross_revenue` is accepted only as `null`; the browser never supplies a price and the proxy strips `market_price_inr_per_quintal`.
- **Local verification:** Space `test_api.py` + `test_space_app.py` 14 tests (13 offline, 1 live NASA POWER test skipped unless `RUN_LIVE_WEATHER_TEST=1`; the Flask live check passes with it enabled); server `npm test` 36/36; client `npm test` 20/20 plus `npm run build`, `npm run lint` and `tsc --noEmit`; end-to-end Node proxy ↔ Space harness against the live URL 21/21 (in_season Thanjavur Rice Kharif 2013 = 29.147 q/ha, 90% interval 16.986–50.015, harvest 291.47 t, `gross_revenue` null with smuggled price stripped; pre_sowing coordinate mode 28.424 q/ha; `Paddy` 422, unknown district 404, missing location 400, invalid state 400, 17 KB body 413; options cached). Docker is unavailable on this machine, so the Dockerfile image build itself is unverified locally (not used by the deployed Gradio Space).
- **Live Space verification (2 Jan 2027):** `https://sriganesh712-yield-prediction.hf.space` — stage `RUNNING` on `zero-a10g`; `GET /health` 200 (`crops: 8, states: 33, districts: 652`, modes `in_season`/`pre_sowing`); `GET /` 200 Gradio dashboard with no named endpoints and no prediction form; `GET /options` 401 without token, 200 with token; `POST /predict` for Thanjavur Rice Kharif 2013 returned 29.147285483297843 q/ha with interval 16.986–50.015 (4.6 s cold, 3.5 s cached); the Space secret `ML_SERVICE_TOKEN` matches `server/.env` `YIELD_SERVICE_TOKEN`. A 404-envelope bug found by the live e2e run (JSON-accepting clients were getting generic `not_found` instead of `location_not_found`) was fixed and re-verified 21/21.
- **Remaining deployment / owner actions:** the live Space is ready; set Render's `YIELD_SERVICE_URL=https://sriganesh712-yield-prediction.hf.space` and `YIELD_SERVICE_TOKEN` to the same `ML_SERVICE_TOKEN` secret, then redeploy Render. No new Vercel variables are needed. `server/.env` already carries these values locally (not committed). If the Space is unavailable, the yield view fails closed with a service-unavailable message; the previous static table is gone, so revert this change to restore it. `YieldPrediction/Dockerfile` remains an alternative HTTPS container host fallback if preferred.
- **Caveats:** labels cover 1998–2010 (backtest 2012–2014); intervals are crop-conditional empirical split-conformal ranges; low-yield risk, stress watch flags and harvest windows are heuristics, not field-validated probabilities; public Space artifacts are downloadable by anyone with access; no revenue flow exists yet.
