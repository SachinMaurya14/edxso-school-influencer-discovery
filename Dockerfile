# EDXSO — Production Container Image (Node.js 22 + ONNX Runtime CPU)
# Target sizing recommendation: 1 vCPU, 1 GiB RAM, min 0 / max 1 instance, concurrency 4
# Default Mode A: Public Synthetic Demonstration (EDXSO_ALLOW_USER_IMPORTS=false)

FROM node:22-bookworm-slim AS base

ENV NODE_ENV=production \
    PORT=8080 \
    EDXSO_ALLOW_USER_IMPORTS=false \
    EDXSO_MODEL_CACHE_DIR=/app/.cache/huggingface \
    EDXSO_MODEL_LOCAL_ONLY=true

WORKDIR /app

# Install dependencies reproducibly (installs onnxruntime-node native CPU binaries for Linux)
COPY package.json bun.lock* package-lock.json* ./
RUN npm install --no-audit --no-fund

# Copy application source, synthetic fixtures, and safe public evaluation artifacts
COPY tsconfig.json vite.config.ts index.html metadata.json server.ts ./
COPY shared ./shared
COPY server ./server
COPY src ./src
COPY scripts ./scripts
COPY data/fixtures ./data/fixtures
COPY data/evaluation ./data/evaluation
COPY reports/evaluation ./reports/evaluation

# Build compiled static frontend bundle (dist/) without bundling server ML weights
RUN npm run build

# Pre-download and verify pinned Xenova/all-MiniLM-L6-v2 (q8) weights during image build
RUN EDXSO_MODEL_LOCAL_ONLY=false npm run prepare:model

# Enforce non-root execution with write access only to the model cache directory
RUN chown -R node:node /app/.cache
USER node

EXPOSE 8080

CMD ["node", "server.ts"]
