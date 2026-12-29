# AgroNex engineering and release audit

**29 December 2026 · `main` at `8266b9e` plus local changes · Windows, Node 24.18.0, npm 12.1.0**

**What this repo does:** AgroNex lets farmers keep crop records, exchange advice, check forecasts and prices, and send questions or images for analysis. The React app reads and writes Firestore directly. A Node API handles forecasts, alerts, chat and optional image forwarding; a separate Vercel function serves market prices. This review assumes a shared public app on a small single-instance Render plan. No production traffic distribution or service-level targets were supplied.

## Decision

**Local GO for release review and authorized staging. Production NO-GO.** The main app and the separately versioned `CropDiseaseDetection` checkout at `6dae94b` were tested together locally. See [final verification](#final-verification) and the [release handoff](RELEASE.md) for version identifiers, packaging, configuration and remaining approvals. Earlier audit results are dated separately. Release conditions:

1. **Coordinate the private Firestore rules and client.** The revised `firestore.rules` lives outside Git. The local pair passed. Verify that the staged release uses those same rules. Existing rules can reject new reply batches and post deletion; existing browser sessions can fail under the revised rules. Record the rules version privately and plan a short write freeze or forced reload.
2. **Prove identity and integration in staging.** Validate a real Firebase token, allowed origins, both chat modes, inference, five-day weather, optional UV and the Mumbai market function. Confirm the actual model names, quotas, responses and provider data-handling terms. The backend and web app currently target the same fixed Firebase project. Use a purpose-built staging pair with a separate project before testing writes.
3. **Prove operational recovery.** Confirm alerts reach an owner, document an acceptable outage and data-loss window, and restore a recent backup into an isolated project. Verify rollback of the compatible client, API and rules. A green `/health` only proves that HTTP is responding.
4. **Qualify ML capacity and access.** Coordinate the server-only shared secret between Node and the Space. Verify actual Linux container startup, concurrency, memory headroom, non-sensitive sample predictions and cold starts against an agreed workload. Do not publish the authenticated Space while clients still depend on tokenless direct access.

No code was pushed, no deployment or production data operation was performed, and no credentials were rotated. The existing `render.yaml` edit enabling `ALLOWED_ORIGINS` was preserved and completed. New files are untracked; private rules must stay ignored. Include all intended source files, tests, the WebP and both lockfiles in review.

## Final verification

**29 December · local isolation only.** The two working trees remain uncommitted. [RELEASE.md](RELEASE.md) identifies the compatible app, ML, checkpoint and private rules. Its version table takes precedence over historical measurements below. Both `RELEASE.sha256` files passed independent `sha256sum --check` runs. The fresh test copy matched all 104 app and 13 ML inputs plus private rules byte for byte. It excluded project environment files. Tests used loopback services, `demo-agronex`, signed fixtures and cached dependencies. No remote deployment, provider load, production credential use or hosted data access.

### Defects found in the final pass

- **Scan capacity after disconnect.** While the signing keys were loading, four HTTP clients disconnected. Verification completed after their `close` events, so each request took a scan slot with no remaining event to release it. The next valid upload returned 503 with zero inference calls. The shared Firebase verifier now stops when the response has been destroyed. `server/test/scans.test.js` covers the handoff. Replaying the four disconnects over HTTP returned 200 on the next scan and made exactly one inference call. The separate queued-disconnect, five-second wait, overflow, release and capacity tests also passed. Admission stays at four active files and two waiting requests before parsing.
- **Worker availability.** The original 120-second silence watchdog was shorter than the previous 167.8-second Windows cold start. Gunicorn 23's sync worker increments its request counter for health checks as well as predictions. A 50–60 request recycle could repeatedly leave the sole worker cold. Retained one sync worker, set the watchdog to 240 seconds, disabled count-based recycling, limited access logs to method, path, status and duration, and set 75 seconds for graceful termination. The watchdog also applies to a stuck request. Require upstream draining, readiness gating, RSS alerts and a tested restart procedure. The client, proxy and platform can time out sooner; neither a watchdog nor a keep-alive proves readiness.
- **Node shutdown.** The previous 10-second forced exit could interrupt normal admitted scans. The new 75-second cap accommodates five seconds waiting and up to two 30-second upstream attempts under normal upload conditions. A production-dependency process received the SIGTERM handler event while a request body was open, accepted the rest after 11 seconds, validated the request and exited zero. This was a Windows handler simulation. Check actual signal forwarding and the platform's termination deadline.
- **ML packaging.** Added independent Git exclusions for credentials, environments, caches and stray checkpoints. Restricted Docker context to the required files and added a build-time SHA-256 check for the reviewed Git LFS bytes. Verified the local file size, digest, LFS pointer and Dockerfile agree. The parent ignores the whole nested checkout and private rules. No image was built here.

### Final evidence

| Check | Result |
|---|---|
| Clean dependencies | Offline npm installs: 492 client, 133 server, 113 production-only. Both full trees passed `npm ls --all`; 492/133 cached signatures verified. npm blocked three client postinstall scripts by default; builds and tests worked with them blocked. All 675 lock entries use npm registry URLs and SHA-512 integrity. Fresh Python 3.12.12 environment: 44 packages plus test-only `psutil`; `uv pip check` passed. The first offline attempt only saw the CPU index's incompatible MarkupSafe cache; resolving across both caches succeeded. Linux x86-64 dry resolution selected 43 packages. |
| Advisory limits | Full and runtime-only `npm audit --offline` reported zero on each lock, which supplies no fresh registry evidence. Python `uv audit --offline` lacked cached metadata for `hf-xet`. All 45 installed name/version pairs are a subset of the prior 54-package environment. Recheck live advisories and the built Linux image before approval, including Pillow `GHSA-rr9w-vmjp-9cg9` discussed below. |
| Code and integration | **30/30 Node**, no skips; 75.87% lines, 68.35% branches, 76.54% functions. **18/18 Vitest** including the market function. Four jsdom workers initially timed out during setup under concurrent load; all five files passed serially, then with default parallelism in 11.14 s. No assertion, deadline or test isolation changed. Strict TypeScript, zero-warning client ESLint, supplemental JS lint (26 files), syntax checks (29 JS/MJS, seven Python), both Git whitespace checks, credential-pattern checks and workflow hygiene passed. |
| Auth and browser | Two-account Firestore rules passed ownership, invalid writes, likes, atomic replies, deletion guards and cleanup. Both proxy and legacy-direct Chromium journeys passed desktop/mobile checks, privacy, streaming interruption, cloud restore and the 21-thread export/clear case with 251 messages. Separate browser → Express → real Flask inference rejected an unsigned emulator token, accepted a signed fixture and rendered the 600 × 232 PNG. This does not establish hosted token issuance. |
| Production build | 20 JS chunks, largest 351,679 bytes. No source maps, demo project, loopback API URLs or checked server secret patterns. Production preview passed at 390 and 1,440 px; 448,027 encoded bytes on welcome. SHA-256 of the sorted build file manifest: `7e52e51810794f84d6814bf5b16e867b1783425d53b1596ecf80b8672fd2bf9d`. Production-only API passed 40/40 concurrent health checks in 524 ms, CORS, preflight, auth, malformed requests, missing configuration and shutdown. |
| Operations | `actionlint`, render settings and secret placeholders, Vercel routing declarations, Docker source paths and 13/13 expected monitoring outcomes passed. The two provider configuration files are identical to the previously schema-validated files. No schema refetch. Two-client Redis simulation passed lock ownership, exclusion, shared cache and expiry; a closed socket confirmed initial local fallback. |
| ML | **5/5 Python**: auth failures, startup failure, decode limits, real JPEG/PNG and numerical equivalence. Fifteen classes, three augmentations; fixed-input contiguous and channels-last logits agree within `rtol=atol=1e-4` with the same winner. A separate 64-prediction Flask test-client run verified every PNG and crossed the old recycle threshold. Cold startup 73.8 s; RSS after predictions 1/10/50/64 was 508.7/486.0/483.3/491.9 MiB; peak 552.3 MiB. This short run cannot establish long-term memory stability. A 512 MiB budget is inadequate for the observed peak. |

### Final load results

**376/376 mixed HTTP requests passed**, including 16 authenticated proxy scans. The single CPU worker also passed **20/20 serial predictions** at 2,760 / 3,005 / 3,102 ms p50 / p95 / max. The two profiles ran sequentially with the final verifier and the same workload described below. Each made ten upstream weather fixture calls. A separate seven-key weather burst had a 42 ms median and seven upstream calls for 140 reads.

| Profile | Ready from launch | Mixed duration | HTTP 200 | Scan p50 / p95 | Health / weather / alerts / market p95 | Peak Node / ML RSS |
|---|---:|---:|---:|---:|---:|---:|
| Burst | 63.553 s | 24.136 s | 188/188 | 6,220 / 11,751 ms | 53 / 226 / 226 / 182 ms | 120 / 556 MiB |
| Steady | 58.847 s | 47.722 s | 188/188 | 2,653 / 3,338 ms | 63 / 216 / 216 / 190 ms | 112 / 555 MiB |

Each scan p95 is the maximum of eight samples. The Windows WSGI harness starts traffic after readiness and uses synthetic provider delays. These results support local handoff only. Measure Linux cold-start traffic, sustained RSS, recovery after worker loss and queue rejection rates against approved targets on the intended hosting tier.

### Recovery and rollback

The Firebase emulator export took 26.737 s. Fresh imports with the previous snapshot and candidate rules took 31.200 s and 27.003 s including startup, verification and shutdown. Both restored two synthetic accounts, eight documents, counters and a pending deletion, with six cross-account reads denied. The two rules files were byte-identical. This drill cannot establish managed recovery objectives or compatibility with a different ruleset.

The older snapshot passed 40/40 health probes in 340 ms, auth denials, CORS, shutdown and 390/1,440 px welcome/login smoke checks. **It cannot proxy to the protected Space.** Switching signed requests through the actual Node versions against a local token-checking fixture produced:

| API selected | Protected fixture | Browser-facing API |
|---|---:|---:|
| Candidate | 200 | 200 |
| Previous token-capable API | 200 | 200 |
| Older tokenless API | 401 | 502 |
| Candidate restored | 200 | 200 |

Anonymous requests returned 401 at every API. No Firebase bearer reached the fixture. The prior token-capable server differed from this release in `index.js` and `services/firebaseAuth.js` (SHA-256 prefixes `c948fc78e196` and `8702b694175d`), so it lacks the shutdown and disconnect fixes. These are local compatibility checks only. Record an approved, supported rollback set and test the real hosting switch before go-live.

## Local staging verification

**Scope, 28 December 2026.** No hosted environment was authorized for this pass. No login to a hosted project, deployment, paid API calls, production writes, credential changes or external load traffic. The isolated app copy omitted `.env` files. Emulator services and test servers listened on loopback; `demo-agronex` used synthetic identities only. The CPU tests loaded the supplied local checkpoint. Public schema, package metadata, Google signing-key availability and one Open-Meteo forecast were checked read-only. All measurements are machine-specific.

The disposable staging workspace was `%LOCALAPPDATA%\Temp\opencode\agro-hn4YG1`. `client/dist` is the standard build; `emulator-dist` is the isolated proxy-mode build; `staging-ml` is the Python 3.12 environment. Treat this workspace as private and temporary: it includes private rules, a synthetic export and local test certificates. Do not deploy it or rely on it as a backup. Reproduction commands below use the two source checkouts. No test service needs to stay running.

| Gate | Executed evidence | Status outside this machine |
|---|---|---|
| Firestore + client | Private rules SHA-256 `1c299abc24598415716852daccca16bcc78c6ec384389f94eb5796dd1210a719`; client SHA-256 prefixes `716c82592a560ef2` (`CommunityConnect.tsx`), `39ca3ec264e8a07e` (`chatService.ts`). Verified byte equality against the test copy. The two-account rule suite passed owner isolation, atomic reply, duplicate-like, late-write and cleanup cases. | Deployed rules and mixed old/new clients unverified. The private file and nested ML repo are ignored by the parent Git repo; record each release separately. |
| Isolated build | Prevented emulator builds from falling back to Render or sending weather coordinates to an external fallback. Non-loopback backend and ML endpoints now fail locally in emulator mode. Production fallback behavior is preserved. | The normal production bundle targets hosted Firebase. Never use that bundle for synthetic writes. Existing local environment files were not used as staging credentials. |
| Render / Vercel | The final `render.yaml` and `client/vercel.json` instances passed `jsonschema` validation against [Render](https://render.com/schema/render.yaml.json) and [Vercel](https://openapi.vercel.sh/vercel.json). The Vercel schema itself fails strict draft meta-validation in its unused `experimentalTriggers` definition; direct instance validation succeeded. Verified `server/`, Node 24, `npm ci --omit=dev`, startup, `/health`, secret placeholders, `bom1`, SPA rewrites and market handler tests. Native production-dependency smoke: 40/40 concurrent probes in 455 ms and 598 ms on rerun plus preflight, denied origins, unavailable config and clean shutdown. | Actual project roots, secrets, platform rewrite precedence, CDN, regional connectivity, autoscaling, proxy trust and deployment history require provider access. |
| Identity / providers | Firebase Auth emulator signups and sign-ins, signed JWT fixtures, wrong audience and expiry checks. Google's public JWKS returned HTTP 200. One real Open-Meteo call through `getWeatherSummary` returned five days and numeric humidity in 1,892 ms. GitHub Models used the real SDK against loopback HTTPS. Market and UV credentials were not used. | Live Firebase tokens, Google OAuth, GitHub Models, data.gov.in, Tomorrow.io, hosted Space and managed Redis remain unverified. No application auth bypass was installed. |
| Monitoring | Fixed the GitHub Actions probes to reject a degraded HTTP 200 and added an optional Vercel market check. Extracted the four actual Bash steps and ran them with `curl` and checksum-verified jq 1.8.1 against a loopback server. **13/13 expected outcomes:** eight successful normal/recovery cases; nonzero exits for degraded Node, degraded ML, malformed market records, short forecast and invalid alerts. `actionlint` and four repository-hygiene steps passed. | Hosted schedules, receiver delivery, escalation, alert ownership, production traces and retention policies remain unverified. The optional probes require configured URLs. |
| Backup / restore | Added `client/test/recovery.mjs`. Firebase CLI exported Auth and Firestore with two synthetic users and eight documents. First restore check hit a connection reset and an offline read. Reusing the same export, two fresh emulator imports passed in **30.275 s** and **30.771 s** including startup, assertions and shutdown. Both logins, private reads, six denied reads, settings, crop, message, reply, counters and a pending deletion were checked. | This exercises fixture restoration only. Neither managed backups nor a representative recovery time or data-loss window has been proved. |
| Rollback | Preserved the pre-follow-up production bundle, API sources and private rules in a disposable snapshot. Replay passed 40/40 Node probes in 554 ms, CORS and denial paths, clean shutdown and Chromium welcome/login at 390 and 1,440 px. Restored the synthetic export with the snapshot rules and again with current rules; the files were identical. | No hosting switch, changed-rules downgrade, historical ML redeploy or production data restore. An older tokenless proxy would fail against the protected Space. Keep compatible artifacts or disable scans during rollback. |

### Newly verified defects and fixes

- **High — the client rejected successful Space predictions.** The original Flask route returned HTTP 200 with `score` only. The client required `confidence`. `api/app.py` now returns both, and `CropDiseaseDetection.tsx` accepts either, preserves zero and checks top-five score ranges. The Playwright fixture checks the legacy response and displayed percentage.
- **High — direct inference was open and readiness could be misleading.** `api/app.py`, `api/config.py`, `server/routes/diseaseRoutes.js`, `render.yaml` and provider tests now implement a server-only `ML_SERVICE_TOKEN` via `X-ML-Token`. The Space returns 503 if the required secret or complete model initialization is missing and 401 for unauthenticated predictions. The proxy keeps Firebase credentials separate and limits plaintext transport with a service token to loopback. The Space checks JPEG/PNG format and a 16-million-pixel limit before RGB conversion, with one multipart part and a 10 MiB default request limit. The Node file limit is 8 MiB. No real secret was generated for deployment.
- **Medium — missing or misleading Grad-CAM.** The unmodified inference code returned `gradcam: null` because the pinned Matplotlib no longer provided `cm.get_cmap`. It also selected the unaugmented class independently of the response. `api/ml_service.py` uses the winning augmented class, computes gradients only from the last convolution, and builds a three-panel PNG with OpenCV. The original image appears in the returned graphic. Treat response bodies as sensitive.
- **Dependency and packaging risk.** The 84,800,301-byte checkpoint matched Git LFS SHA-256 `9286a82e1d18d6ff4f99f6be170fe6ad25c820ac0bb285870c91e2ed01a02cdc`. Load uses `weights_only=True`. The original API was reproduced on Python 3.10 with a newer CPU runtime and forced restricted loading. The updated Dockerfile uses Python 3.12, CPU Torch 2.13.0 / torchvision 0.28.0, an unprivileged user and explicit copies. Updated Flask and Pillow pins address advisories on the original versions. Linux x86-64 dependency resolution was checked by dry run, not by a container build. The local 54-package verification environment, including test tools and the earlier plotting dependency, passed `uv pip check`. A PyPI advisory lookup flagged Pillow 13.0.0 `GHSA-rr9w-vmjp-9cg9` with no listed fix. The affected ImageMath integer operations are not used by this JPEG/PNG path. Track upstream and recheck the final image, including system packages and transitives.
- **Limits of the model test.** A 15-class checkpoint and synthetic or repository JPEG/PNG inputs establish that the pipeline runs. They provide no accuracy, calibration, safety-of-advice or crop-specific quality evidence. Some checkpoint labels lack exact disease metadata and receive generic advice. Require reviewed labeled samples and content review before relying on recommendations.

### Regression and browser evidence

- **28 December: 29/29 Node, 18/18 Vitest, 5/5 Python tests passed.** API coverage: 75.84% lines, 68.06% branches and 77.22% functions. Both full npm audits returned zero vulnerabilities. The loopback HTTPS test runs ten authenticated chat calls (13 SDK requests), including four simultaneous completed streams with verified overlap. Inference tests exercised both JPEG and PNG, malformed and oversized requests, missing/wrong service tokens, failed startup, a decoded attention PNG and the 15-class checkpoint. The optimized CPU layout matched the original layout's logits within `rtol=atol=1e-4` on a fixed tensor and preserved the winning class.
- Strict TypeScript, zero-warning client lint, supplemental ESLint on 26 JS files and whitespace checks in both repositories passed. Both emulator builds excluded the hosted API fallback and hosted project ID. **Two full Chromium runs passed** with direct and proxied scan fixtures, signup, profile, community writes, cross-account isolation, 21-thread export/clear including a 251-message thread, mobile navigation and cloud restore. The direct fixture received no bearer token. This direct mode is for legacy providers only.
- Restored and verified the standard production build: 20 JS files, largest 351,679 bytes, workflow budget passed, no source maps or checked secret names, local backend or demo project. Welcome/login preview passed at 390 and 1,440 px (eight resources, 448,024 encoded bytes per welcome screen). These browser tests used local interception.
- **Browser → Express → Flask → real model:** a separate audit-only Chromium run signed up on the Auth emulator, asserted HTTP 401 for its unsigned token, then substituted a signed fixture at the test boundary. Express verified that fixture and supplied its own ephemeral service token. The browser sent a re-encoded JPEG, received HTTP 200 from inference and successfully decoded the 600 × 232 Grad-CAM PNG. No browser request reached an external host. This covers transport and rendering; only a hosted Firebase project can prove real token issuance.
- `node --check` passed on 29 JS/MJS files. A filename-only scan of 102 parent and 11 nested text files matched only the public Firebase web identifier. No service credential was added to either checkout. All 103 non-Markdown parent files and the separate private rules matched the staging copy byte-for-byte. All nine Bash blocks passed syntax checks.
- A closed loopback Redis connection left local reads and writes available with no distributed lock. This verifies initial fallback only. A separate negative configuration test rejected a non-loopback HTTP inference endpoint when a service token was present. Render's four secret placeholders were verified as `sync: false` with no inline values.

### Load test design and findings

`server/test/local-load.mjs` drove 30 simulated sessions, staggered 100 ms apart on one IP. Each requested health, two forecasts, two alert lists and one market response. Eight sessions uploaded a 137 KB repository JPEG to the real Express proxy using signed test identities. Two groups of four started about 12 seconds apart. No external load was generated. Weather and market providers used 180/250 ms fixtures; 60 forecasts and 60 alert reads shared ten upstream weather calls. The real CPU model ran three augmentations plus Grad-CAM behind a single synchronous loopback WSGI worker (`server/test/local_inference.py`). Twenty more sequential direct predictions measured worker latency independently of Node. Times include local HTTP transfer. RSS is the process working set, not a container memory limit.

| Local run | Mixed HTTP result | Scan p50 / p95, successful only | Serial ML p50 / p95 | Peak Node / ML RSS |
|---|---|---|---|---|
| Initial functional Grad-CAM fix | 185/188; 3 busy (1.60% overall, 37.5% of scans) | 18,838 / 24,559 ms | 6,175 / 8,366 ms | 104 / 907 MiB |
| Restricted gradients and OpenCV panels | 186/188; 2 busy (1.06% overall, 25% of scans) | 8,320 / 14,923 ms | 3,364 / 4,356 ms | 106 / 537 MiB |
| Channels-last CPU layout and smaller PNG | 187/188; 1 busy (0.53% overall, 12.5% of scans) | 6,164 / 11,786 ms | 3,004 / 3,368 ms | 107 / 552 MiB |
| Same version, scans spaced about six seconds apart | 188/188; zero errors | 3,071 / 4,174 ms | Separate serial stage omitted | 114 / 553 MiB |
| Bounded admission wait, first burst rerun | 188/188; zero errors | 6,211 / 11,938 ms | 2,878 / 3,139 ms | 108 / 553 MiB |
| First steady rerun with wait | 186/188; two weather 500s (1.06%), all scans passed | 3,029 / 3,292 ms | Omitted | 104 / 556 MiB |
| **Final burst** | **188/188; zero errors** | **5,110 / 10,908 ms** | **2,829 / 2,928 ms** | **126 / 556 MiB** |
| **Final steady** | **188/188; zero errors** | **1,652 / 2,343 ms** | Omitted | **104 / 556 MiB** |

The first three burst runs failed the harness's zero-error assertion. The four-slot guard prevented more simultaneous uploads to a serialized worker. The first OpenCV result increased the response from about 186 KB to 569 KB. Scaling each panel to 200 pixels and using PNG compression reduced it to about 229 KB. The CPU layout change preserved all three augmentation passes and the winning-class heatmap. Observed sequential median fell from 6.175 s to 3.004 s, and peak worker RSS from 907 to 552 MiB across those runs. Host activity varied. These numbers cannot establish a production throughput guarantee.

`server/routes/diseaseRoutes.js` now lets at most two additional requests wait up to five seconds **before** multipart buffering. Four active files remain the maximum. A full queue or expired wait returns HTTP 503 with `Retry-After: 5`. `server/test/scans.test.js` held four active uploads, verified timeout, released two waiters, rejected overflow and confirmed new work could proceed. A separate HTTP disconnect test verified that cancelling a queued request released its position and never started inference. This limits short spikes; sustained demand beyond one worker's capacity still requires capacity planning. A 512 MiB worker budget would be below the observed peak.

The first steady rerun crossed 15:00 UTC. The weather fixture had cached only the previous hour, so two requests correctly rejected missing current humidity. The fixture now supplies two hours. A deterministic clock-boundary test confirmed hour selection and the missing-value path. No production weather check was relaxed. The real-model Chromium check passed again after the admission change.

**28 December profiles:** 376/376 mixed requests, including 16 proxied predictions, plus 20/20 separate worker predictions. Burst duration 20.992 s; steady duration 46.646 s. Burst / steady p95 in milliseconds: health 455 / 41, forecast 550 / 208, alerts 550 / 208, market 129 / 214. Each profile has only eight scan samples, so scan p95 is the slowest observation. Startup from process creation to model readiness took **167.8 s and 47.9 s** on Windows, including interpreter and module startup. This variability and a worst observation beyond the then-configured 120 s Gunicorn timeout warrant a Linux cold-start and worker-replacement test before rollout. The local harness sends traffic after readiness. These zero-error runs do not cover traffic during a cold start.

For the **28 December** tests, SHA-256 prefixes of the client scan component and proxy route were `81c2e34068a8` and `072a50a095a5`. ML prefixes: `api/app.py` `da714b6b860c`, `api/ml_service.py` `b4b87fbf8b80`, Dockerfile `2336b7b41ce0`, requirements `6040f8b3005a`. The Dockerfile changed on 29 December; use the current manifest for release matching.

### Reproduce local inference and recovery

Use the main and ML checkouts together in a clean workspace and install Git LFS weights. Run after the two npm installs. Use Python 3.12; on Windows use `py -3.12` if installed via the Python launcher, and set `PY` to the full path of `../.ml-test/Scripts/python.exe`. Place the virtual environment outside both repositories.

```bash
set -eu
python3.12 -m venv ../.ml-test
PY="$(cd ../.ml-test && pwd)/bin/python"
"$PY" -m pip install torch==2.13.0+cpu torchvision==0.28.0+cpu --index-url https://download.pytorch.org/whl/cpu
"$PY" -m pip install -r CropDiseaseDetection/requirements.txt psutil
"$PY" -m pip check
(cd CropDiseaseDetection && "$PY" -B -m unittest -v test_api)
node server/test/local-load.mjs "$PY"
node server/test/local-load.mjs "$PY" --steady
```

The load harness exits nonzero on **any** failed response, including intentional load shedding. Inspect the per-route sample counts as well as HTTP status totals. The local worker sends RSS headers only in the test wrapper. Windows reports peak working set; on other platforms the wrapper may only report a final RSS sample. Run the following from the repository root with the reviewed private rules. Use a new directory for every seed. Protect the export even though it contains demo accounts only.

```bash
set -eu
test -s firestore.rules
backup="$(mktemp -d)/backup"
drill() {
  npx --yes firebase-tools@16.0.1 emulators:exec --project demo-agronex \
    --only auth,firestore --config firebase.local.json "$1" "$backup" \
    "node client/test/recovery.mjs $2"
}
drill --export-on-exit seed
drill --import verify
```

## Architecture and trust boundaries

| Path | Data and controls | Remaining boundary |
|---|---|---|
| Browser → Firebase Auth and Firestore | Accounts, profile, settings, crops, assistant history and shared posts. UID ownership and community validation live in rules. | Node middleware cannot police direct Firestore writes. Community names are self-reported; signed-in readers can see author IDs and like lists. |
| Browser → Express → GitHub Models | Bearer token on both chat routes. Express builds the system instruction and sends recent messages and preferences to the SDK. | Disabling history prevents app persistence of new conversations. The provider still receives prompts. No live revocation or disabled-account lookup. |
| Browser → Express → separate ML service | Browser resizes and re-encodes the image. The proxy checks format, uses a generic filename, and forwards the file with a separate service credential. | Direct mode bypasses Node and cannot use the protected Space. The Python service was exercised locally. Model quality and hosted retention remain unverified. |
| Browser → Express → Open-Meteo / Tomorrow.io | Rounded coordinates, in-flight request sharing, process memory or optional Redis. Browser can fall back to Open-Meteo. | Approximate coordinates still appear in alert URLs and may appear in infrastructure logs. Missing optional UV is represented as zero for API compatibility. |
| Browser → `/api/market-prices` | Vite proxies locally to Express; Vercel runs a separate function in `bom1`. Server-side key, fixed state, shared CDN caching. | Regional connectivity, CDN behavior and actual data freshness need hosted verification. |

## Findings and implemented changes

Severity describes the original impact. **Fixed locally** means code changed and relevant local checks ran. Hosted behavior remains subject to the gates above.

### High severity — fixes require release verification

| # | Severity and failure | Change and evidence | Residual risk |
|---|---|---|---|
| 1 | **High — anonymous inference.** Chat and image requests could consume provider capacity without identifying a user. CORS alone could not prevent this. | `server/index.js`, `server/services/firebaseAuth.js`, `client/src/components/{AIAssistant,CropDiseaseDetection}.tsx`, `client/src/config/backend.ts`: all four AI paths now require a Firebase ID token before parsing. `jose` checks Google keys, RS256, project, issuer, subject and time claims. Offline signed fixtures exercised accepted, malformed, wrong-project and expired tokens. | Older clients will get 401. Browser configuration must name a trusted API. Token verification relies on public-key availability; already issued tokens can remain usable until expiry. |
| 2 | **High — inconsistent access and community data.** Matching display names could expose delete controls. Separate reply and count writes could diverge. A reply could land during deletion. | `CommunityConnect.tsx`, private `firestore.rules`, `firebase.local.json`, `client/test/firestore.integration.mjs`: owner UID checks, restricted like changes, atomic reply plus counter using `lastReplyId`, bounded reply reads, deletion flag and 200-document pages. Two emulator accounts tested denied and permitted operations including late writes. | Deploy the matching rules. Multi-page deletion can stop halfway; retry it. An owner deleting a parent outside the app can still leave subcollections. |
| 3 | **High — history loss and incomplete erasure.** Creating another thread silently removed the oldest at 20. Display limits also restricted export/clear. Unsaved replies could disappear. | `client/src/services/chatService.ts`, `AIAssistant.tsx`, `Settings.tsx`, `contexts/UserSettingsProvider.tsx`: explicit deletion, latest 100 for display, unrestricted server reads for export, 250-message delete pages, atomic append and counter, thread deletion guard, visible errors, privacy-preserving reset. Browser verified interrupted streams, both reply modes and omission of unsaved exchanges. | Export gathers all data in browser memory. Clearing covers chat and preferences only. No automatic expiry was enabled. Simultaneous creation of an entirely new thread on another device can fall outside a clear operation. |
| 4 | **High — account mixing and false save confirmation.** The dashboard used guest/unscoped records; logbook writes were unacknowledged and no remote restore ran. Returning Google users could overwrite profile data. | `App.tsx`, `main.tsx`, `contexts/`, `Login.tsx`, `Signup.tsx`, `Input.tsx`, `ProfileMenu.tsx`, `services/googleSignIn.ts`, `Dashboard.tsx`, `FarmLogbook.tsx`, `hooks/useLocalStorage.ts`, `utils/{activityStore,dateUtils}.ts`: remount by UID, initialize Google profiles only on first sign-in, wait for writes, sync snapshots, query account counts and validate dates/area. Browser switched users, cleared local storage and restored the edited crop. | Browser caches remain on the device. UID scoping prevents accidental UI mixing; it cannot protect against another person inspecting the browser profile. Legacy numeric local-only IDs are retained to avoid data loss. Google OAuth and failed profile sync need staging checks. |
| 5 | **High — unbounded concurrent image memory and upstream error disclosure.** File-size limits alone left concurrent buffers unconstrained. Raw provider messages reached callers. | `server/routes/{diseaseRoutes,chatRoutes}.js`, `server/services/lib-fetch.js`, `client/api/market-prices.js`: one JPEG/PNG, 8 MiB limit, MIME/signature checks, four active scans per process, bounded attempts, abort on disconnect, sanitized failures and redirect restrictions. Tests held four scans, observed 503 on the fifth, then verified capacity returned. | Four is a conservative local choice. Four 8 MiB inputs can use more than 32 MiB after copies, multipart framing and responses. Signatures do not prove an image decodes safely. Measure process memory with actual inference before raising the limit. |
| 6 | **High — unreliable build safeguards.** The CI secret pattern was parsed as a Git option, and grep errors could pass. Development dependencies produced two high findings (`parse5`/`jsdom`, GHSA-wp8c-jm64-5g84). | `.github/workflows/ci-cd.yml`, `.gitignore`, both package manifests and locks: filename-only scanning with `-e` and exit validation, expanded key patterns, full audits, upgraded jsdom, Playwright tests, CodeQL v4, strict lint and failing scheduled forecast checks. Repository checks and dependency verification passed locally. | Pattern checks cannot certify all secret formats or history. Hosted CodeQL and branch protection still need confirmation. |

### Medium severity — fixes and remaining limits

| # | Severity and failure | Change and evidence | Residual risk |
|---|---|---|---|
| 7 | **Medium — concurrent cache misses delayed weather.** Requests could race before a shared promise existed. Redis lease release used separate read and delete commands. | `server/services/{lib-cache,redis-store,weatherService}.js`, `server/routes/{alertRoutes,marketRoutes,weatherRoutes}.js`: reserve promises before async work, release owned leases atomically, limit connection waits, validate responses and bound stale market fallback. Stub benchmark below; two Redis clients exercised a local simulation. | An eight-second wait can expire before another instance completes. The cache reduces duplicate calls without guaranteeing exactly-once provider traffic. |
| 8 | **Medium — misleading guidance.** Missing weather data could look favorable. Default coordinates were indistinguishable from device data. A minimum price was shown as a previous price, and static estimates implied measured confidence. | `client/src/services/{weatherService,alertService,cropDataService}.ts`, `utils/{location,irrigationUtils}.ts`, `types/index.ts`, `Dashboard.tsx`, `WeatherWidget.tsx`, `Header.tsx`, `MarketPrices.tsx`, `YieldPrediction.tsx`: validate forecasts, label fallback, reduce location precision, scope caches, surface outages, show reported ranges and arrival dates, remove invented trends and confidence. Vitest and browser checks passed. | Forecasts and rule-based advice are approximate. Yield remains an illustrative table. No agronomic accuracy study was run. |
| 9 | **Medium — unreliable model responses.** A partial stream could be treated as complete, retries multiplied and failed calls could disclose internals. | `server/routes/chatRoutes.js`, `client/src/components/AIAssistant.tsx`, `CropDiseaseDetection.tsx`: bound calls, stop on disconnection, require stream completion, avoid fallback after any output, validate predictions, sanitize Markdown and disallow embedded images. Local HTTPS SDK test exercised six requests and nine provider calls. | End-to-end latency includes proxy buffering and provider cold starts. Interactive stop cannot cancel an already committed Firestore write. |
| 10 | **Medium — deployment drift and observability.** Proxy trust and origin matching were broad; liveness competed for quota; Docker copied the entire server tree. Documentation named different models and routes. | `server/{index.js,config.js,Dockerfile,.dockerignore}`, `render.yaml`, `README.md`: explicit origins, one trusted proxy hop only when configured, liveness outside quotas, Docker allowlisted copies and port-aware health probe, corrected route/model guidance. Native production smoke and config checks passed. | Confirm real proxy topology and exact origin list. Health does not check provider credentials. Docker and managed-service behavior are still unverified. |
| 11 | **Medium — preferences could be lost or misrepresented.** Late saves could display the wrong status. A retention slider suggested automatic deletion without an implementation. | `Settings.tsx`, `services/userSettingsService.ts`, `contexts/UserSettingsProvider.tsx`: track current changes, roll back to acknowledged settings, explain manual deletion and preserve privacy on reset. A failed settings read keeps chat private and blocks changes, incomplete export and destructive reset until reload. `client/src/__tests__/settings.test.tsx` covers failed reads, continued logout access and rejected saves. | Some controls store preferences only, including digest frequency, market alerts, sound and sidebar persistence. No delivery worker or analytics pipeline was verified. Simultaneous writes from different devices can still conflict. |

### Performance and maintenance

12. **Low — unnecessary initial transfer.** `Welcome.tsx` now loads a 1,680 × 1,118 WebP made from the supplied JPEG. The original remains available. `App.tsx` waits until first open to request the assistant and its history. `client/index.html` no longer points at a missing Vite favicon. The browser asserted that the assistant chunk was absent before the first open.
13. **Low — duplicate code and dependencies.** Node 24 provides fetch, FormData and UUID generation. Removed direct `node-fetch`, `form-data` and `uuid`, added `jose` for verification and Playwright as a client development dependency. Removed unused `client/src/utils/{debounce,fetchWithTimeout,retryFetch}.ts`; hooks and providers now live separately. The old package overrides were retained. Dependency upgrades unrelated to findings were left for separate compatibility testing.

## Original audit evidence (before the staging follow-up)

Tests ran against local source or a synchronized isolated copy without project `.env` files. The standard client build and the emulator-enabled build were separate. The private rules were copied separately for the emulator. Provider fixtures used synthetic data. Timing figures describe this machine only.

| Check | Observed result |
|---|---|
| Baseline → final suites | Express/Node **12 → 28 passed**, zero skipped on the final run; Vitest **4 → 16 passed** in five files. Separate Firestore integration test passed. |
| API coverage | Node test coverage excluding `test/**`: **75.44% lines, 67.33% branches, 77.22% functions**. Lowest line coverage: Redis 39.76%, alert routes 56.82%. Standalone smoke, Redis and browser checks are outside these percentages. |
| Install and package integrity | Clean `npm ci` in both packages and `npm ci --omit=dev` for the isolated API passed. `npm ls --all` passed. Both locks had registry URLs and integrity metadata. `npm audit signatures` verified 492 client and 133 server signatures, including 95 and 8 attestations respectively. npm blocked unapproved install scripts for `@firebase/util`, `esbuild`, `protobufjs`; the clean build still passed. |
| Advisories and age | Full and runtime-only audits reported **zero vulnerabilities** in both final trees. Baseline runtime audits were clean. `npm outdated --depth=0` returned 1 with 20 client and 9 server packages behind latest, including React, Firebase, Vite, Express and ioredis. These are upgrade candidates, separate from registry advisories. |
| Static checks | TypeScript strict project build with no emit passed. Client ESLint **5 warnings → 0**, zero errors. Additional ESLint recommended checks passed across 24 API and test JS files using Node globals and browser globals for Playwright. `node --check` passed on 27 JS/MJS files. No project formatter script or formatter configuration found. `git diff --check` and new-file whitespace checks passed. |
| Configuration and hygiene | Parsed Render/Actions YAML and Vercel/Firebase JSON. actionlint 1.7.12 passed. Ran all four workflow hygiene shell steps and the JS budget step in Git Bash. A filename-only pattern scan of 99 working-tree text files matched only the public Firebase web identifier. No private key or `.env` file was added. No exhaustive history scan. |
| Production client | Vite 7.3.8, 2,171 modules, 20 JS chunks, all under 600 KiB. No emulator project, test API URL, source maps or checked server variable names in standard output. Static preview loaded welcome and login at 390 and 1,440 px with non-local requests intercepted. The hero returned successfully. The welcome screen loaded eight resources totaling 448,024 encoded body bytes at each width. |
| Browser and emulator | Playwright with installed Chromium 156, Firebase CLI 16.0.1 and Java 25, `demo-agronex` only. Desktop 1,300 × 900 and mobile 390 × 844: signup, profile edit, dashboard, forecasts, market, crop selection, rejected then valid prediction, logbook add/edit, activity, community post/like/reply/delete, failed then successful streaming, history-off reply, export/reset, account isolation, login, restore and delete. No unexpected console or network failures. Browser API calls were intercepted; Express was tested separately. |
| API and platform smoke | Production-mode Node with production-only dependencies, bound to loopback. **40/40** simultaneous `/health` requests finished in **130 ms** total on the last run. Confirmed `no-store`, `nosniff`, missing config, 400/401/403/404, CORS preflight, and clean exit 0 after invoking the SIGTERM handler through test IPC on Windows. No real OS/container termination test. |
| Failure and concurrency | Signed fixture tokens and mocked Google keys, malformed payloads, timeouts, long retry delays, shared 10/min AI and 200/15 min global IP quotas, upload checks and saturation, fallback and broken SSE, two callers sharing weather/alert reads, ten market requests sharing one fetch plus a cache hit. Real SDK to loopback HTTPS with a temporary test CA. Two `ioredis` clients against `fakeredis` with Lua confirmed owner-only release, exclusion, shared reads and expiry. |

### Measurements

| Measure | Before | After | Interpretation |
|---|---:|---:|---|
| Median cold weather burst | 203 ms | 39 ms | **80.8% lower**. Seven distinct cold keys, 20 concurrent service calls per key, identical 30 ms provider fixture, seven upstream calls in each run. Final rerun: 90, 39, 33, 32, 38, 39, 53 ms. No real network or Redis in this benchmark. |
| Welcome image | 799,497 B | 230,938 B | **71.1% smaller**, saving 568,559 bytes on a cold load. |
| Assistant JS | 176.99 kB / 54.13 gzip | 176.87 kB / 54.17 gzip | Transfer deferred until requested. Compressed size slightly increased. |
| Largest JS chunk, Firebase | 346.93 kB | 351.68 kB | Increased about 4.75 kB; 108.79 kB gzip after changes. |

No sustained load, production percentile, capacity or field web-vitals claim follows from these measurements.

**Additional browser evidence:** Both scan configurations passed the expanded two-account journey. The test required an authorization header for the proxy and checked that direct `/external/predict` had none. It seeded 20 additional threads, exported **21** including **251** messages in one older thread, cleared the history, queried the message collection directly for leftovers and verified an empty re-export. The disabled history preference survived reset. After adding the settings-load failure guard, the proxy journey and standard production preview passed again. Those checks cover a complete, connected run. They do not prove atomic deletion across devices or availability during a network partition.

**Original review:** 58 tracked paths changed, including the existing Render edit, plus 21 new files including this report. All 100 non-Markdown files in the Git-visible working tree matched the isolated verification copy byte-for-byte. The private rules were handled separately. No unresolved Git entries. Deployment commands were not run.

## Local verification

Use Bash or Git Bash in a disposable copy containing all reviewed files, without `.env` files or inherited production credentials. `npm ci` replaces `node_modules`. Use Node 24 and OpenSSL on `PATH` (the HTTPS SDK test otherwise skips). The audit machine used `npm.cmd` under PowerShell. The following are equivalent reproduction commands from the repository root.

```bash
set -eu
git diff --check
for package in client server; do
  (
    cd "$package"
    npm ci
    npm ls --all
    npm audit
    npm audit --omit=dev
    npm audit signatures
    npm test
  )
done
(
  cd client
  npm run lint -- --max-warnings 0
  npx tsc -b --noEmit --force
  VITE_USE_EMULATORS=false VITE_DISEASE_API_URL='' npm run build
)
(
  cd server
  node --experimental-test-coverage --test --test-coverage-exclude='test/**' 'test/*.test.js'
  node test/weather-burst.mjs
)
actionlint .github/workflows/ci-cd.yml
```

`npm outdated --depth=0` in each package is advisory and returns 1 when newer packages exist. `actionlint` is a separate executable. For the API production check, run the following in a separate disposable copy, then use the second block in another terminal. Stop the local server with Ctrl+C.

```bash
cd server
npm ci --omit=dev
NODE_ENV=production HOST=127.0.0.1 PORT=5000 ALLOWED_ORIGINS=http://localhost:5173 npm start
```

```bash
base=http://127.0.0.1:5000
curl -fsSi "$base/health"
curl -si -X POST "$base/chat"                         # 401, before body parsing
curl -si -X POST "$base/disease"                      # 401
curl -si -H 'Origin: https://example.invalid' "$base/health"  # 403
curl -si -X POST -H 'Content-Type: application/json' -d '{}' "$base/weather"  # 400
curl -si "$base/market-prices"                       # 503 with no key
node -e 'const start=performance.now(); await Promise.all(Array.from({length:40},async()=>{const r=await fetch("http://127.0.0.1:5000/health");if(!r.ok||(await r.json()).status!=="ok")throw Error("probe failed")})); console.log("40 probes, ms:",performance.now()-start)'
```

### Emulator and browser tests

Use the reviewed private rules file, a JDK/JRE compatible with the Firestore emulator (tested on Java 25) and Firebase CLI 16.0.1. Run sequentially, with free loopback ports 8080, 9099, 4173 and the emulator control ports. The CLI may download emulator binaries. Use `CHROMIUM_PATH` for an existing compatible browser, or install Chromium as below. Do not upload the emulator `dist/` directory.

```bash
set -eu
test -s firestore.rules
(cd client && npx playwright install chromium)
emulate() {
  npx --yes firebase-tools@16.0.1 emulators:exec --project demo-agronex \
    --only auth,firestore --config firebase.local.json "$1"
}
emulate 'node --test client/test/firestore.integration.mjs'
for mode in proxy direct; do
  ml=''
  export TEST_DIRECT_ML=false
  if [ "$mode" = direct ]; then
    ml=http://127.0.0.1:5077/external
    export TEST_DIRECT_ML=true
  fi
  (
    cd client
    VITE_USE_EMULATORS=true VITE_BACKEND_URL=http://127.0.0.1:5077 \
      VITE_DISEASE_API_URL="$ml" npm run build
  )
  emulate 'node client/test/browser.mjs'
done
unset TEST_DIRECT_ML
(cd client && VITE_USE_EMULATORS=false VITE_DISEASE_API_URL='' npm run build)
```

The browser intercepts port 5077; no service or API secrets are needed there. The API tests use signed fixtures independently. The additional static preview, simulated Redis, dependency metadata and shutdown probes were audit-only tools in the isolated workspace. The commands above cover the application suites, emulator checks, browser journey and timing benchmark. CI does not currently run the private-rules or browser checks; require separate evidence for each rules/client pair.

## Release runbook — requires approval, not executed

### Before deployment

1. Record the reviewed revision, both lockfiles, the private rules version, last compatible releases and environment variable names. Require successful GitHub Actions checks, including CodeQL, on that revision. Confirm automatic deployments are held until the approval step. The workflow verifies builds and probes URLs; hosting providers manage deployments separately.
2. Prepare a separate staging Firebase project, matching web configuration in `client/src/firebase.ts` and matching verifier project in `server/services/firebaseAuth.js`. The repository defaults point to the existing project. Rebuild after changing these values. Confirm sign-in methods and authorized domains, browser key restrictions and Google public key egress. Keep the private rules in controlled storage. Test existing and new records, including old clients with an open tab.
3. On Render use the `server/` root, Node 24, `npm ci --omit=dev`, `npm start`, `/health`, `NODE_ENV=production` and the platform's assigned `PORT`. Set exact comma-separated `ALLOWED_ORIGINS` (scheme, host, optional port, no path), a least-privilege `GITHUB_TOKEN` for Models and a trusted HTTPS `ML_SERVICE_URL` without `/predict`. Confirm the number of trusted proxy hops. The default Models endpoint is `https://models.github.ai/inference`. `TOMORROW_KEY` and TLS `REDIS_URL` are optional. Test real Redis expiry, failover, reconnect and Lua permissions if enabled.
4. On Vercel choose `client/` as project root, Node 24, `npm ci`, `npm run build`, output `dist`. Set trusted HTTPS `VITE_BACKEND_URL` and server-only `DATA_GOV_API_KEY` in the correct environment. Leave `VITE_DISEASE_API_URL` and `VITE_USE_EMULATORS` unset. Verify `/api/market-prices` resolves to the `bom1` function and returns JSON through the SPA rewrite. Never include secrets in `VITE_*`.
5. In the two server-side secret stores configure the same high-entropy `ML_SERVICE_TOKEN`. Do not use a `VITE_` variable. Keep `REQUIRE_ML_TOKEN` enabled. Deploy the token-capable proxy and proxy-mode client first, refresh stale sessions, then enable the protected Space. Confirm the Space `/health` returns `ok` with 15 classes, direct anonymous `/predict` returns 401 and authenticated proxy uploads succeed. Confirm decoded image limits, retention, provider budgets and a representative load test from intended regions. Include cold starts, overlapping chat streams, concurrent scans, a provider outage and process restart. Measure peak RSS and queueing. Use shared quotas or an upstream gateway before adding replicas; each process currently has its own IP buckets and four scan slots. Users on the same network may share a bucket.

### Controlled rollout

Run the same sequence in staging first. Set project IDs and URLs explicitly in the operator's environment. Use the hosting dashboards for the linked projects, or the following commands with authenticated CLIs and approved targets. Vercel commands assume an already linked `client/` directory. Render commands assume the CLI points to the intended workspace and the selected Git commit is available there.

```bash
set -eu
: "${FIREBASE_PROJECT_ID:?approved target project required}"
: "${RENDER_SERVICE_ID:?approved API service required}"
: "${RELEASE_SHA:?reviewed full commit required}"
: "${ML_RELEASE_SHA:?reviewed full ML commit required}"
: "${RULES_SHA256:?approved private rules digest required}"
test -s firestore.rules
test "$(git rev-parse HEAD)" = "$RELEASE_SHA"
test -z "$(git status --porcelain)"
test "$(git -C CropDiseaseDetection rev-parse HEAD)" = "$ML_RELEASE_SHA"
test -z "$(git -C CropDiseaseDetection status --porcelain)"
printf '%s  firestore.rules\n' "$RULES_SHA256" | sha256sum --check -
sha256sum --check --quiet RELEASE.sha256
(cd CropDiseaseDetection && sha256sum --check --quiet RELEASE.sha256)
render deploys create "$RENDER_SERVICE_ID" --commit "$RELEASE_SHA" --wait
```

Check that valid tokens work and anonymous AI calls return 401. Keep community writes paused during the rules/client transition and require stale tabs to reload. Deploy from the same reviewed checkout:

```bash
firebase deploy --only firestore:rules --config firebase.local.json --project "$FIREBASE_PROJECT_ID"
(cd client && vercel deploy --prod)
```

`--prod` targets the linked project's production environment. For staging use an isolated staging project or a preview deployment with its own preview variables and explicitly allowed origin. Verify read/write permissions with synthetic accounts in staging only. After promotion use read-only synthetic probes and confirm the recorded release versions before resuming writes.

```bash
set -eu
set -o pipefail
: "${API_URL:?HTTPS API origin required}"
: "${WEB_URL:?HTTPS frontend origin required}"
curl -fsS "$API_URL/health" | jq -e '.status == "ok"'
curl -fsS "$API_URL/alerts?lat=10.96&lon=79.38" | jq -e 'type == "array"'
curl -fsS -H 'Content-Type: application/json' -d '{"lat":10.96,"lon":79.38}' \
  "$API_URL/weather" | jq -e '.forecast | type == "array" and length >= 5'
curl -fsS "$WEB_URL/api/market-prices" | jq -e '.records | type == "array"'
```

In staging, use test accounts to verify real email and Google sign-in, denied cross-user reads, profile persistence, CRUD, replies, both chat modes, stream termination and one non-sensitive image. Review provider responses and billing, and inspect logs for inadvertent personal data. The default client and API cannot be independently rolled back to an unauthenticated pairing without reopening the original risk.

### Monitoring and rollback

- Configure workflow `PROD_BACKEND_URL`, `PROD_DISEASE_API_URL` and `PROD_FRONTEND_URL`. The scheduled check (`*/14 * * * *`) covers backend health, alerts and forecast length. ML and market probes run only when their URLs are set. These checks cannot detect a broken sign-in, a stalled chat, bad rules or stale prices. Route failures to a named on-call owner and exercise the notification path using a staging failure.
- Track request count, p95 latency, 401/403/429/5xx by route, upstream timeouts, stream completion, scan saturation, RSS, Redis availability, Firestore denials/reads, inference spend and market-data age. Exclude query strings, bodies, bearer headers, coordinates, image data and user identifiers from logs. Suggested initial investigation triggers: two failed synthetic checks in succession, 5xx above 2% for five minutes with meaningful traffic, or sustained memory above 80% of the instance limit. Calibrate with staging data.
- **Stop rollout immediately** for cross-user access, missing records, new permission failures, credential leakage or degraded authenticated inference. Pause affected writes or disable the affected route at the gateway. Preserve redacted evidence. Restore the previous compatible client deployment in Vercel, API revision in Render and privately versioned rules as a coordinated set. If the last API allowed anonymous inference, keep those routes disabled until a safe build is ready. Repeat smoke and permission checks before resuming traffic.
- **Recovery drill:** define recovery time and acceptable data loss with an owner. Confirm managed Firestore backups and retention, IAM, protected storage, and a separate Auth recovery process. Restore into an empty, isolated target with outbound integrations disabled. Compare document counts, sample UID ownership, crop records, message and reply subcollections, counters and deletion flags. Re-run permission tests. Record elapsed recovery time and the restored timestamp. Reconcile authorized deletions since the backup before any approved cutover. Never overwrite the live database as a diagnostic step.
- **Interrupted cleanup:** retry the in-app clear or owner deletion after connectivity returns. Check `deleting` documents and remaining children privately. A missing parent requires an authorized operator to reconcile orphaned records. Preserve local-only legacy logbook entries until the owner verifies the cloud copy. Rollback of application binaries cannot recover deleted data.

## Limits and final gate

Docker and Podman were unavailable and WSL was disabled on this machine. Render uses native Node. If distributing the optional container, verify on a Docker host with `docker build -t agronex-api:audit server` and `docker run --rm -p 127.0.0.1:5000:5000 agronex-api:audit`, then run the loopback checks. For the separate Space, run `docker build -t agronex-ml:audit CropDiseaseDetection` and `docker run --rm -e ML_SERVICE_TOKEN -p 127.0.0.1:7860:7860 agronex-ml:audit` with an ephemeral test credential available only to the local services. The Linux Gunicorn process, sustained memory behavior, forced worker replacement, managed Redis, credentialed providers, deployed rules, live OAuth, hosted CI, real alert delivery, other browser engines, accessibility conformance and managed disaster recovery are outside executed coverage. No live database or deployment was used for validation.

**Final production decision: NO-GO.** Before approval, record the actual app, ML and private rules versions together; verify hosted identity and provider paths, including the shared service credential; demonstrate Linux worker capacity under an agreed traffic profile; and obtain evidence of alert delivery, managed restore and compatible rollback. The local-only scope leaves these conditions open.
