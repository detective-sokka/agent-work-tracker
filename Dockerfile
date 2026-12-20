FROM node:26-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.27 AS server
WORKDIR /server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/*.go ./
RUN CGO_ENABLED=0 go build -o taskboard .

FROM alpine:3
COPY --from=server /server/taskboard /usr/local/bin/
COPY --from=web /web/dist /app/web
ENV HOST=0.0.0.0 PORT=3000 DB_PATH=/data/taskboard.db WEB_DIR=/app/web
# The data volume's files belong to user 1000, from the earlier Node image.
RUN mkdir /data && chown 1000:1000 /data
USER 1000:1000
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --start-interval=1s \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1
CMD ["taskboard"]
