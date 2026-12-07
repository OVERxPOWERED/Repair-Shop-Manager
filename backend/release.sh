#!/bin/sh
# One-off release tasks: run once per deploy, before traffic moves to the new revision.
set -e
echo "==> Running database migrations..."
python manage.py migrate --noinput
echo "==> Ensuring cache table exists..."
python manage.py createcachetable
