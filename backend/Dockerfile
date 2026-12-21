FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund
COPY src/*.js src/*.sql ./src/
RUN mkdir -p /app/data && chown node:node /app/data
ENV HOST=0.0.0.0 PORT=8080 DB_FILE=/app/data/parkcar.sqlite NODE_ENV=production
USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
