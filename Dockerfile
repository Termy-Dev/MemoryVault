FROM node:24-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && mkdir -p /data && chown node:node /data
USER node
ENV VAULT_DIR=/data
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0"]
