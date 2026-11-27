#!/bin/sh
# テスト用のイメージ（docker/dev.Dockerfile）で、npm test を実行する。
# 引数を渡すと、npm test の代わりにそのコマンドを実行する（例：npm run test:container -- npx vitest run tests/unit）
set -eu
cd "$(dirname "$0")/.."
docker build -t oslaf-dev -f docker/dev.Dockerfile .
docker run --rm --init \
  --user "$(id -u):$(id -g)" -e HOME=/tmp -e CI="${CI:-}" \
  -v "$PWD":/work -w /work \
  oslaf-dev sh -c 'npm ci --no-audit --no-fund && if [ "$#" -gt 0 ]; then "$@"; else npm test; fi' sh "$@"
