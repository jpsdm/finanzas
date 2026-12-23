# syntax=docker/dockerfile:1
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
# os manifestos de todos os workspaces, mas só as dependências do que vai na imagem
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
RUN npm ci --workspace @finanzas/web --workspace @finanzas/core --include-workspace-root
COPY . .
WORKDIR /app/apps/web
RUN BUILD_STANDALONE=1 npx next build && find .next/standalone -name ".env*" -delete

FROM base AS runtime
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3210 TZ=America/Sao_Paulo
# npm e yarn não são usados para rodar, e só trariam vulnerabilidades
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
  && mkdir data && chown node:node data
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/packages/core/drizzle ./packages/core/drizzle
USER node
EXPOSE 3210 3211
VOLUME /app/data
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3210/configuracoes').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "apps/web/server.js"]
