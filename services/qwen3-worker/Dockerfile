# Private CPU-Only Qwen3-4B-Instruct-2507 Worker (Cloud Run, asia-south1)
# Serves an OpenAI-compatible /v1/chat/completions endpoint via llama-server (llama.cpp).
# Zero secrets baked into this image. Model weights are fetched at Docker build time
# so Cloud Run cold starts NEVER download from Hugging Face.

# Pin to a verified digest/build tag when promoting to production:
# e.g. ghcr.io/ggml-org/llama.cpp:server-bXXXX
FROM ghcr.io/ggml-org/llama.cpp:server

ARG MODEL_REPO="unsloth/Qwen3-4B-Instruct-2507-GGUF"
ARG MODEL_FILE="Qwen3-4B-Instruct-2507-Q4_K_M.gguf"
ARG MODEL_SHA256=""

ENV PORT=8080 \
    MODEL_PATH="/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf" \
    MODEL_ALIAS="qwen3-4b-hhxr"

USER root
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /models \
    && curl -fSL --retry 3 --retry-delay 5 \
       "https://huggingface.co/${MODEL_REPO}/resolve/main/${MODEL_FILE}" \
       -o "${MODEL_PATH}" \
    && FILE_SIZE="$(stat -c%s "${MODEL_PATH}")" \
    && test "${FILE_SIZE}" -ge 2000000000 \
    && if [ -n "${MODEL_SHA256}" ]; then echo "${MODEL_SHA256}  ${MODEL_PATH}" | sha256sum -c -; fi \
    && chmod 0444 "${MODEL_PATH}"

EXPOSE 8080

# Mandatory CPU-only flags per SAMADHAAN HHXR zero-cost guardrails:
# - --n-gpu-layers 0  (CPU only, zero GPU cost)
# - --jinja --reasoning off  (clean Qwen3 structured tool_calls without thinking-mode leakage)
# - -c 4096 -t 4 -np 1  (bounded KV cache inside 6 GiB RAM, concurrency 1)
# - No --metrics flag exposed; Cloud Run uses GET /health for startup/liveness probes.
ENTRYPOINT ["/bin/sh", "-c", "exec llama-server --host 0.0.0.0 --port ${PORT:-8080} -m ${MODEL_PATH} --alias ${MODEL_ALIAS} --n-gpu-layers 0 --jinja --reasoning off -c 4096 -t 4 -np 1"]
