#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
CONTAINER=""

cleanup() {
  if [[ -n "$CONTAINER" ]]; then
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

pnpm --dir "$ROOT" build:server

if [[ -z "${TEST_POSTGRES_URL:-}" ]]; then
  command -v docker >/dev/null
  CONTAINER="seerr-books-migrations-$$"
  docker run --rm -d --name "$CONTAINER" \
    -e POSTGRES_PASSWORD=postgres \
    -p 127.0.0.1::5432 \
    postgres:17 >/dev/null

  PORT_OUTPUT="$(docker port "$CONTAINER" 5432/tcp)"
  export TEST_POSTGRES_URL="postgresql://postgres:postgres@127.0.0.1:${PORT_OUTPUT##*:}/postgres"
  export TEST_POSTGRES_CONTAINER="$CONTAINER"

  READY=false
  for _ in {1..30}; do
    if docker exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1; then
      READY=true
      break
    fi
    sleep 1
  done

  if [[ "$READY" != true ]]; then
    echo "Postgres 17 did not become ready" >&2
    exit 1
  fi
fi

node "$ROOT/fork/tests/migrations/run.mjs"
