# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/cli/package.json packages/cli/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY scripts/build.mjs scripts/
COPY examples/mobile/ examples/mobile/
COPY packages/cli/src/ packages/cli/src/
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium ca-certificates tini git fonts-liberation fonts-noto-cjk fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node /work
ENV NODE_ENV=production WV_BROWSER_PATH=/usr/bin/chromium WV_OFFLINE=1
COPY --from=build /app/node_modules/ /app/node_modules/
COPY --from=build /app/packages/cli/dist/ /app/packages/cli/dist/
COPY packages/cli/package.json packages/cli/LICENSE /app/packages/cli/
COPY packages/cli/templates/ /app/packages/cli/templates/
COPY packages/cli/assets/ /app/packages/cli/assets/
COPY packages/cli/examples/lumo-tasks/ /app/packages/cli/examples/lumo-tasks/
USER node
WORKDIR /work
ENTRYPOINT ["/usr/bin/tini", "--", "node", "/app/packages/cli/dist/cli.mjs"]
CMD ["demo", "--mode", "standard", "--fps", "30", "--format", "webm", "--sfx", "--no-preview", "--out", "/work/out"]
