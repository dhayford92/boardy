# Boardy API image. One process by design (realtime rooms + scheduler live in memory, see
# docs/ARCHITECTURE.md section 13), so no gunicorn worker pool.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

RUN chmod +x docker-entrypoint.sh && useradd --create-home --uid 1000 boardy && chown -R boardy /app
USER boardy

EXPOSE 8000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
