# Linux-окружение для интеграционных тестов расширения (@vscode/test-electron).
# Содержит Node.js, виртуальный дисплей Xvfb и библиотеки, которые нужны Electron.
# Сам VS Code скачивает test-electron при первом запуске и кэширует в томе.
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates git curl xvfb xauth dbus-x11 \
      libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libgtk-3-0 libgbm1 \
      libasound2 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libxfixes3 \
      libxss1 libx11-xcb1 libxshmfence1 libsecret-1-0 libkrb5-3 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /work

# CI=1 включает --no-sandbox в test/integration/runTest.ts: в контейнере
# Electron работает от root, а песочнице Chromium нужны user namespaces.
ENV CI=1 \
    DONT_PROMPT_WSL_INSTALL=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false
