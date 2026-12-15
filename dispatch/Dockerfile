# Build stage: dependencies are pinned in go.mod/go.sum, so builds are reproducible
FROM golang:1.24-alpine AS build

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -o /out/dispatch .

# Run stage: small image, runs as an unprivileged user
FROM alpine:3.20

RUN adduser -D -u 10001 dispatch
COPY --from=build /out/dispatch /usr/local/bin/dispatch
USER 10001

CMD ["dispatch"]
