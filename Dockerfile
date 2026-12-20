# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src src
COPY tests/fixtures tests/fixtures
RUN pnpm build

FROM build AS deploy
RUN pnpm prune --prod

FROM node:22-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright NODE_ENV=production
WORKDIR /app
COPY --from=deploy /app/package.json ./
COPY --from=deploy /app/node_modules node_modules
COPY --from=deploy /app/dist dist
RUN node node_modules/playwright-core/cli.js install --with-deps --no-shell chromium \
 && rm -rf /var/lib/apt/lists/*
USER node
# Chrome's sandbox needs user namespaces, which Docker's default seccomp profile blocks.
# The container is the isolation boundary here; see README "Running in Docker".
ENV SHOPPERF_CHROME_FLAGS="--no-sandbox --disable-dev-shm-usage"
ENTRYPOINT ["node", "dist/cli.js"]
CMD ["--help"]
