---
name: hhxr-zero-cost-cloudrun
description: Enforces zero-cost and low-credit Google Cloud Run, Firestore free-tier, Secret Manager, and CPU-only Qwen3-4B llama-server constraints for SAMADHAAN HHXR. Use whenever editing Dockerfiles, Cloud Run deployment commands, Firestore/memory stores, Secret Manager scripts, or Phase 2 LLM inference worker code.
---

# SAMADHAAN HHXR — Zero-Cost Cloud Run & Qwen3-4B Guardrails

This project runs on limited Google Cloud / Google AI Pro free credits in **`asia-south1`**. Prevent surprise billing, idle GPU drain, and paid Firestore features on every change.

## 1. Cloud Run Compute & Billing Discipline
- **No always-on VMs and no GPU instances by default:** Never provision Compute Engine VMs or Cloud Run L4 GPUs (instance-based billing + ~10-minute idle tail rapidly drains small credit pools).
- **Request-based scale-to-zero only:** Always deploy with `--min-instances=0` and `--cpu-throttling` so billing stops immediately after each HTTP request completes.
- **Main portal (`samadhaan-os-hhxr`, `asia-south1`):**
  - Keep `--max-instances=1` while `AUTH_STORE_DRIVER=memory` is active so OTP challenges, rate limits, and single-flight Drive sync stay consistent. Remove this cap only after auth storage moves to Firestore.
  - Keep `GET /api/health` strictly non-blocking and fast (`200`).
  - Preserve `Dockerfile` standalone copy of `public/` (`geojson/**`, `maplibre-gl-worker.mjs`, `audio/**`).

## 2. Secret Manager Hygiene (Windows / PowerShell Safe)
- **Runtime Service Account:** `medical-migration-sa@medical-migration.iam.gserviceaccount.com` (must hold `roles/secretmanager.secretAccessor`).
- **Preserve all 9 active Secret Manager bindings** on `samadhaan-os-hhxr`:
  - `NEXTAUTH_SECRET`, `APPS_SCRIPT_OTP_ENDPOINTS_JSON`, `AUTH_OTP_PEPPER`, `AUTH_SELECTOR_SECRET`
  - `META_APP_SECRET`, `META_WABA_ID`, `META_WHATSAPP_TOKEN`, `META_PHONE_NUMBER_ID`, `META_WEBHOOK_VERIFY_TOKEN`
- **Zero-CRLF blind uploads:** Never pipe `Get-Content | gcloud secrets ... --data-file=-` on Windows (appends `\r\n` and breaks auth headers/HMACs). Always trim in memory, write UTF-8 (no BOM, no trailing newline) to a temporary file in `$env:TEMP`, upload via `--data-file`, and delete in `finally {}` without ever printing values.
- **No scratch scripts left in repo:** Delete temporary `.ps1` / `.mjs` ingestion or smoke scripts from `HHXR/` before committing.

## 3. Firestore Free-Tier Boundaries
- **Single `(default)` database only:** Use zero-dependency Firestore REST v1 (or `@google-cloud/firestore`) against the `(default)` database via Application Default Credentials.
- **Forbidden paid features:** Never create named Firestore databases, enable Firestore TTL delete policies, enable PITR, or configure scheduled backups.
- **Lazy in-code expiry:** Store `expiresAt` timestamps on OTP challenges (`10` min) and staged writes (`5` min) and reject/overwrite expired records lazily in application code.
- **Bounded memory fallback:** Default `WHATSAPP_STORE_DRIVER=memory` for local dev and unit tests, enforcing strict max-entry caps (`<= 5,000`–`10,000` entries) and TTL pruning to prevent OOM.

## 4. Phase 2 CPU-Only LLM Worker (`hhxr-qwen3-4b`)
- **Deterministic-first routing (~80% zero-LLM traffic):** Handle `ping`, Email OTP onboarding, interactive button/list taps, `Confirm & Save` / `Cancel`, structured commands, and reminder digests deterministically in Node/TypeScript. Invoke the LLM worker ONLY for open-ended natural-language messages.
- **Runtime & model standard:** Serve **`Qwen3-4B-Instruct-2507` (`Q4_K_M`, ~2.5 GB)** via CPU-only **`llama-server` (`llama.cpp`)** — never `vLLM` on CPU.
- **Mandatory `llama-server` flags:**
  - `--n-gpu-layers 0`
  - `--jinja --reasoning off` (prevents thinking-mode parsing glitches that break structured `tool_calls` on `4B` models)
  - `-c 4096 -t 4` (caps KV-cache RAM cleanly inside `6 GiB`)
- **Cloud Run worker profile:**
  - `--region=asia-south1 --cpu=4 --memory=6Gi --concurrency=1 --min-instances=0 --max-instances=2 --timeout=120 --no-allow-unauthenticated --cpu-throttling`
  - Authenticate gateway-to-worker calls privately via Cloud Run IAM identity tokens.
- **Model loading:** Package weights in a dedicated container layer or regional `asia-south1` Cloud Storage mount — never download from Hugging Face on cold start.

## 5. Free Proactive Alerts
- Keep reminder triggers on CPU-only HTTP/Cloud Scheduler calls guarded by timing-safe `WHATSAPP_REMINDER_CRON_SECRET`, sending non-PII digests through the existing free Apps Script mailer rather than paid WhatsApp Utility templates.
