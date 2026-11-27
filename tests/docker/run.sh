#!/bin/sh
# examples/curriculum の Dockerfile のテスト（docs/distribution.md#確認項目）。
# フレームワークと examples/subject を npm pack し、examples/curriculum を一時ディレクトリにコピーして、
# 依存を tarball の参照に書き換えてから docker build する。起動したコンテナに対して docker.spec.ts を実行する。
set -eu
repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
image="oslaf-docker-test"
container=""
cleanup() {
  if [ -n "$container" ]; then docker rm -f "$container" >/dev/null 2>&1 || true; fi
  rm -rf "$work"
}
trap cleanup EXIT

cp -R "$repo/examples/curriculum/." "$work/"
rm -rf "$work/node_modules" "$work/dist" "$work/data" "$work/.astro" "$work/package-lock.json"
framework="$(cd "$repo" && npm pack --ignore-scripts --pack-destination "$work" --silent)"
subject="$(cd "$repo/examples/subject" && npm pack --ignore-scripts --pack-destination "$work" --silent)"
(
  cd "$work"
  npm pkg set "dependencies.oslaf=file:./$framework" "dependencies.@oslaf-examples/math=file:./$subject"
  npm install --package-lock-only --no-audit --no-fund
)

docker build -t "$image" "$work"
container="$(docker run -d -p 127.0.0.1::4321 "$image")"
port="$(docker port "$container" 4321/tcp | head -n 1 | sed 's/.*://')"
base="http://127.0.0.1:$port"
i=0
until curl -fsS -o /dev/null "$base/math/"; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then docker logs "$container"; exit 1; fi
  sleep 1
done

cd "$repo"
OSLAF_DOCKER_URL="$base" npx playwright test --config tests/docker/playwright.config.ts
# 完了の記録が、ボリュームの /app/data に書かれている
docker exec "$container" test -s /app/data/oslaf.db
