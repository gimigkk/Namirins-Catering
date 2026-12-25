# Build context = repo root (preserves C.ROOT = /app/ae and /app/ds/allergens)
FROM python:3.11-slim

WORKDIR /app

# tzdata ensures ZoneInfo("Asia/Jakarta") always resolves on slim Debian images
RUN apt-get update && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/*

COPY ae/requirements.txt /app/ae/requirements.txt
RUN pip install --no-cache-dir -r /app/ae/requirements.txt

COPY ae/app /app/ae/app
COPY ae/palipi /app/ae/palipi
COPY ds/allergens /app/ds/allergens

ENV PYTHONPATH=/app/ae:/app \
    PYTHONUNBUFFERED=1 \
    TZ=Asia/Jakarta

# The service only reads its own code; it never needs root.
USER nobody
EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
