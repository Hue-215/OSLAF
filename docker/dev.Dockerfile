# テスト用のイメージ。examples/curriculum/Dockerfile のビルド用のステージと同じパッケージを導入する
FROM node:22-trixie
COPY tex-packages.txt requirements.txt /tmp/oslaf/
RUN apt-get update \
  && apt-get install -y --no-install-recommends git python3-venv $(cat /tmp/oslaf/tex-packages.txt) \
  && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --no-cache-dir -r /tmp/oslaf/requirements.txt
ENV PATH=/opt/venv/bin:$PATH
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json package-lock.json /tmp/oslaf/
RUN cd /tmp/oslaf && npx -y playwright@$(node -p "require('./package-lock.json').packages['node_modules/playwright'].version") install --with-deps chromium \
  && chmod -R a+rX /ms-playwright
WORKDIR /work
