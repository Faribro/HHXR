# Private `hhxr-qwen3-4b` CPU Cloud Run Worker

Self-contained CPU-only **`Qwen3-4B-Instruct-2507` (`Q4_K_M`, ~2.5 GB)** inference worker served by `llama-server` (`llama.cpp`) over an OpenAI-compatible `/v1/chat/completions` API.

- **Zero GPU cost:** Runs with `--n-gpu-layers 0`, `--min-instances=0`, and `--cpu-throttling` (scale-to-zero).
- **Private IAM only:** Deployed with `--no-allow-unauthenticated`; only `medical-migration-sa` can invoke it via GCP Identity Token (`audience = worker URL`).
- **vLLM-ready:** The HHXR Next.js gateway (`lib/whatsapp/llmAgentAdapter.ts`) speaks standard OpenAI Chat Completions + tool calling and swaps seamlessly to `vLLM` by changing `WHATSAPP_LLM_BASE_URL` and `WHATSAPP_LLM_MODEL`.

## Optional: Pin Exact SHA-256 Digest

Retrieve the verified SHA-256 for `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` from Hugging Face before building, and pass `--build-arg MODEL_SHA256=<sha256>` (or pin the `ghcr.io/ggml-org/llama.cpp:server` digest).

## Deploy Command (Run Only After Approval)

```powershell
# 1. Build & push container image to Artifact Registry (model baked at build time)
gcloud builds submit HHXR/services/qwen3-worker `
  --tag=asia-south1-docker.pkg.dev/medical-migration/cloud-run-source-deploy/hhxr-qwen3-4b:latest `
  --project=medical-migration `
  --region=asia-south1

# 2. Deploy private CPU-only scale-to-zero worker
gcloud run deploy hhxr-qwen3-4b `
  --image=asia-south1-docker.pkg.dev/medical-migration/cloud-run-source-deploy/hhxr-qwen3-4b:latest `
  --region=asia-south1 `
  --project=medical-migration `
  --cpu=4 `
  --memory=6Gi `
  --concurrency=1 `
  --min-instances=0 `
  --max-instances=2 `
  --timeout=120 `
  --no-allow-unauthenticated `
  --cpu-throttling `
  --service-account=medical-migration-sa@medical-migration.iam.gserviceaccount.com

# 3. Allow samadhaan-os-hhxr runtime SA to invoke the private worker
gcloud run services add-iam-policy-binding hhxr-qwen3-4b `
  --region=asia-south1 `
  --project=medical-migration `
  --member="serviceAccount:medical-migration-sa@medical-migration.iam.gserviceaccount.com" `
  --role="roles/run.invoker"
```

## Health Check & Gateway Env Vars

- Worker health endpoint: `GET /health` (no `--metrics` flag exposed)
- Gateway configuration on `samadhaan-os-hhxr`:
  - `WHATSAPP_LLM_ENABLED=true`
  - `WHATSAPP_LLM_BASE_URL=<private Cloud Run URL of hhxr-qwen3-4b>`
  - `WHATSAPP_LLM_MODEL=qwen3-4b-hhxr`
  - `WHATSAPP_LLM_AUTH_MODE=gcp-id-token`
  - `WHATSAPP_LLM_TIMEOUT_MS=45000`
  - `WHATSAPP_TASKS_MODE=cloud-tasks`
