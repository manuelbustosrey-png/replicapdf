# ---------- Etapa 1: compilar la PWA ----------
FROM node:22-bookworm-slim AS web
WORKDIR /app/web

COPY web/package.json web/package-lock.json ./
RUN npm install --no-audit --no-fund
# npm 11 bloquea scripts no aprobados; aprobamos el binario de esbuild.
RUN npm install-scripts approve esbuild >/dev/null 2>&1 || true

COPY web/ ./
RUN npm run build

# ---------- Etapa 2: servidor Python ----------
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    DATA_DIR=/app/backend/data \
    STATIC_DIR=/app/web/dist

WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./
COPY VERSION /app/VERSION
COPY --from=web /app/web/dist /app/web/dist

RUN mkdir -p "$DATA_DIR/files" "$DATA_DIR/tmp"
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=3)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
