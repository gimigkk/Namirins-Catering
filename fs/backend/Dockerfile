FROM node:20-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv libgomp1 \
    && rm -rf /var/lib/apt/lists/*
COPY ds/forecasting/requirements.txt /tmp/ds-requirements.txt
RUN python3 -m venv /opt/ds-venv && /opt/ds-venv/bin/pip install --no-cache-dir -r /tmp/ds-requirements.txt \
    && rm /tmp/ds-requirements.txt
COPY fs/backend/package*.json ./
RUN npm ci --omit=dev
COPY fs/backend/src ./src
COPY fs/backend/migrations ./migrations
COPY fs/backend/seeds ./seeds
COPY --chown=node:node ds/forecasting ./ds/forecasting
COPY --chown=node:node ds/data_public/namirims_synthetic_ops.csv ./ds/data_public/namirims_synthetic_ops.csv
COPY --chown=node:node ds/seed_analytics.sql ./ds/seed_analytics.sql
USER node
EXPOSE 4000
CMD ["node", "src/server.js"]
