# The whole application as one Node server (ADR 0070): planning a large city's loop needs more memory than a
# Cloudflare Worker has, so the host runs this image instead.
FROM node:24-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
# The postinstall script copies MapLibre's workers into public/maplibre; the COPY below adds to public/, it does not
# replace it.
RUN pnpm install --frozen-lockfile
COPY . .
RUN NEXT_OUTPUT=standalone pnpm build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
# The standalone server leaves these two to a CDN by default; here it serves them itself.
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 8080
CMD ["node", "server.js"]
