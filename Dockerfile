FROM node:22-bookworm

WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV DISPLAY=:99

COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile \
    && yarn playwright install --with-deps chromium \
    && apt-get update \
    && apt-get install -y --no-install-recommends xvfb x11vnc novnc websockify x11-utils \
    && rm -rf /var/lib/apt/lists/*

COPY . .
RUN yarn build \
    && mkdir -p .zhikan-data .douyin-session node_modules/.vite-temp \
    && chown -R node:node /app/.zhikan-data /app/.douyin-session /app/node_modules/.vite-temp \
    && mkdir -p /tmp/.X11-unix \
    && chmod 1777 /tmp/.X11-unix

LABEL org.opencontainers.image.source="https://github.com/YQisme/FollowView"
USER node
EXPOSE 8787 6080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
    CMD node -e "fetch('http://127.0.0.1:8787/api/schedule').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"
CMD ["sh", "/app/docker/entrypoint.sh"]
