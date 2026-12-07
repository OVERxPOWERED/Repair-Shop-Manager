#!/bin/sh
set -e

# Render runs migrations here (its free tier has no release step).
# Cloud Run sets RUN_MIGRATIONS_ON_START=false and runs ./release.sh as a Cloud Run job
# instead, so cold starts stay fast (docs/runbooks/deploy-cloud-run.md).
if [ "${RUN_MIGRATIONS_ON_START:-true}" = "true" ]; then
  ./release.sh
fi

# Static files are collected at image build time (Dockerfile).
echo "==> Starting Gunicorn on port ${PORT:-8000}..."
exec gunicorn config.wsgi:application \
  --bind "0.0.0.0:${PORT:-8000}" \
  --workers "${WEB_CONCURRENCY:-2}" \
  --threads "${GUNICORN_THREADS:-2}" \
  --timeout 60
