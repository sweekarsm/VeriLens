FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg libgl1 libglib2.0-0 build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY apps/api/requirements.txt /app/apps/api/requirements.txt
RUN pip install --no-cache-dir -r /app/apps/api/requirements.txt

COPY pyproject.toml /app/pyproject.toml
COPY config /app/config
COPY scripts /app/scripts
COPY apps/api /app/apps/api

ENV PYTHONPATH=/app/apps/api
ENV VERILENS_ROOT=/app
ENV VERILENS_COMPUTE_PROFILE=lite
ENV MEDIA_RETENTION_HOURS=24

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
