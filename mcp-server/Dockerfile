# brewpage-mcp image; build context = mcp-server/. Default CMD = stdio (catalogs).
# Remote Streamable HTTP: command ["node", "dist/http.js"], port 8787, see README "Remote HTTP mode".
FROM node:24.23.0-alpine3.24@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:24.23.0-alpine3.24@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
# Standalone HTTP owner-token store; a fresh named volume copies this owner and mode.
RUN install -d -o node -g node -m 0700 /var/lib/brewpage-mcp
USER node
EXPOSE 8787
CMD ["node", "dist/index.js"]
