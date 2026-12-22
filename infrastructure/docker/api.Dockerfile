# CareerOS API + worker image (the same image runs `node dist/main.js` or `node dist/worker.js`).
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile --filter @careeros/api... \
 && pnpm -r --filter '@careeros/api^...' run build \
 && pnpm --filter @careeros/api run build \
 && pnpm --filter @careeros/api deploy --prod --legacy /out \
 && cp -r apps/api/dist /out/dist

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out ./
RUN useradd --system --uid 10001 careeros && mkdir -p /data/storage && chown -R careeros /data
USER careeros
ENV STORAGE_DIR=/data/storage API_HOST=0.0.0.0 API_PORT=4000
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=5 CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
