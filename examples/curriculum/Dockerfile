# ビルド用のステージ。図の変換に使うPython・TeX Live・Chromiumは、このステージのみに導入する
FROM node:22-trixie AS build
WORKDIR /app
# *.tgz は、依存をローカルのtarballで指定した場合のみ一致する（ない場合は何もコピーしない）
COPY package.json package-lock.json *.tg[z] ./
RUN npm ci
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3-venv $(cat node_modules/oslaf/tex-packages.txt) \
  && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --no-cache-dir -r node_modules/oslaf/requirements.txt
ENV PATH=/opt/venv/bin:$PATH
RUN npx playwright install --with-deps chromium
COPY . .
# 図の変換のキャッシュ（node_modules/.cache）は、実行用のステージに含めない
RUN npx astro build && npm prune --omit=dev && rm -rf node_modules/.cache

# 実行用のステージ
FROM node:22-trixie-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME /app/data
USER node
EXPOSE 4321
CMD ["node", "dist/server/entry.mjs"]
