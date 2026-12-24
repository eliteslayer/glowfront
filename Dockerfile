# Game server image. Build from the repository root:  docker build -t glowfront-server .
FROM node:22-alpine
WORKDIR /srv
COPY shared ./shared
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev
COPY server ./server
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
USER node
WORKDIR /srv/server
CMD ["npx", "tsx", "src/index.ts"]
