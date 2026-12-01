FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
ENV SKILLS_REGISTRY_PATH=/opt/chemisttasker/skills_registry.json
COPY shared-core/skills_registry.json /opt/chemisttasker/skills_registry.json
ENV LEGAL_DOCUMENTS_PATH=/opt/chemisttasker/legalDocuments.json
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/chemisttasker/browsers
COPY shared-core/src/domains/auth/legalDocuments.json /opt/chemisttasker/legalDocuments.json

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    curl \
    fonts-liberation \
    gcc \
    libcairo2 \
    libffi-dev \
    libgdk-pixbuf-2.0-0 \
    libjpeg-dev \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libpq-dev \
    libssl-dev \
    libxml2 \
    libxslt1.1 \
    postgresql-client \
    python3-dev \
    shared-mime-info \
    zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN python -m patchright install --with-deps chromium \
    && chmod -R a+rX /opt/chemisttasker/browsers \
    && rm -rf /var/lib/apt/lists/*

COPY backend/ .
RUN sed -i 's/\r$//' /app/entrypoint.sh \
    && chmod +x /app/entrypoint.sh \
    && adduser --disabled-password --gecos "" appuser \
    && mkdir -p /app/staticfiles /app/media /app/verification_outputs /app/private_chat_files \
    && chmod 0700 /app/private_chat_files \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 8000

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["daphne", "-b", "0.0.0.0", "-p", "8000", "core.asgi:application"]
