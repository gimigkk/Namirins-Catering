FROM node:20-alpine
WORKDIR /app
COPY fs/backend/package*.json ./
RUN npm ci --omit=dev
COPY fs/backend/src ./src
COPY fs/backend/migrations ./migrations
COPY fs/backend/seeds ./seeds
USER node
EXPOSE 4000
CMD ["node", "src/server.js"]
