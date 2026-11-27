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
fail() {
  echo "$1" >&2
  docker logs "$container" >&2 || true
  exit 1
}
mapping="$(docker port "$container" 4321/tcp)" || fail "コンテナのポートを取得できません"
port="$(echo "$mapping" | head -n 1 | sed 's/.*://')"
[ -n "$port" ] || fail "コンテナのポートを取得できません"
base="http://127.0.0.1:$port"
i=0
until curl -fsS -o /dev/null "$base/math/"; do
  [ "$(docker inspect -f '{{.State.Running}}' "$container")" = "true" ] || fail "コンテナが終了しました"
  i=$((i + 1))
  [ "$i" -lt 60 ] || fail "60秒以内にユニット一覧を取得できません"
  sleep 1
done

cd "$repo"
OSLAF_DOCKER_URL="$base" npx playwright test --config tests/docker/playwright.config.ts || fail "コンテナに対するE2Eが失敗しました"
# 完了の記録が、ボリュームの /app/data のDBに書かれている
rows="$(docker exec "$container" node -e "const { DatabaseSync } = require('node:sqlite'); console.log(new DatabaseSync('/app/data/oslaf.db').prepare('SELECT count(*) AS n FROM lesson_completions').get().n)" 2>/dev/null)" \
  || fail "/app/data/oslaf.db を読めません"
[ "$rows" -ge 1 ] || fail "/app/data/oslaf.db に完了の記録がありません"
echo "Dockerのテストが成功しました"
