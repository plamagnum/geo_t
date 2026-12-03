FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY geoparser ./geoparser
RUN useradd --uid 1000 --create-home parser && mkdir -p /data/uploads && chown -R parser /data
USER parser
CMD ["python", "-m", "geoparser"]
