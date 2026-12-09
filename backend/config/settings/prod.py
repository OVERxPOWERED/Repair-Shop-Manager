"""Production settings. Every secret comes from the environment."""

import hashlib
import os

import dj_database_url
import sentry_sdk
from django.core.exceptions import ImproperlyConfigured
from sentry_sdk.integrations.django import DjangoIntegration

from .base import *  # noqa: F403
from .base import SIMPLE_JWT

DEBUG = False

SECRET_KEY = os.environ.get("SECRET_KEY", "")
if len(SECRET_KEY) < 50 or SECRET_KEY.startswith("fixpro-"):
    raise ImproperlyConfigured("Set SECRET_KEY to a random value of at least 50 characters.")
SIMPLE_JWT["SIGNING_KEY"] = SECRET_KEY  # base.py captured the insecure default; replace it

ALLOWED_HOSTS = [h.strip() for h in os.environ.get("ALLOWED_HOSTS", "").split(",") if h.strip()]
if not ALLOWED_HOSTS:
    raise ImproperlyConfigured("Set ALLOWED_HOSTS.")
CSRF_TRUSTED_ORIGINS = [o.strip() for o in os.environ.get("CSRF_TRUSTED_ORIGINS", "").split(",") if o.strip()]

DATABASES = {"default": dj_database_url.config(conn_max_age=600, ssl_require=True)}

STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

MEDIA_BUCKET = os.environ.get("MEDIA_BUCKET")
if MEDIA_BUCKET:
    STORAGES["default"] = {
        "BACKEND": "storages.backends.s3.S3Storage",
        "OPTIONS": {
            "bucket_name": MEDIA_BUCKET,
            "endpoint_url": os.environ.get("MEDIA_S3_ENDPOINT"),
            "access_key": os.environ.get("MEDIA_S3_KEY_ID"),
            "secret_key": os.environ.get("MEDIA_S3_SECRET"),
            # Neon Object Storage: region from its Connect > Storage tab (e.g. aws-ap-southeast-1 -> ap-southeast-1),
            # path-style addressing only, and no ACL header (buckets are private; ACL calls return 501).
            "region_name": os.environ.get("MEDIA_S3_REGION", "auto"),
            "addressing_style": os.environ.get("MEDIA_S3_ADDRESSING_STYLE", "path"),
            "signature_version": "s3v4",
            "default_acl": None,
            "querystring_auth": True,
            "querystring_expire": 300,  # signed URLs valid for 5 minutes
            "file_overwrite": False,
        },
    }


SENTRY_DSN = os.environ.get("SENTRY_DSN")
if SENTRY_DSN:
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        integrations=[DjangoIntegration()],
        traces_sample_rate=0.1,
        send_default_pii=False,
        release=os.environ.get("APP_VERSION"),
    )

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = os.environ.get("SECURE_SSL_REDIRECT", "true").lower() == "true"
SECURE_HSTS_SECONDS = int(os.environ.get("SECURE_HSTS_SECONDS", "31536000"))  # 1 year HSTS
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SILENCED_SYSTEM_CHECKS = [
    "security.W021",  # HSTS preload is a long-term commitment; decide later
    "drf_spectacular.W001",
    "drf_spectacular.W002",
]

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.db.DatabaseCache",
        "LOCATION": "django_cache",
    }
}
CRON_SECRET = os.environ.get("CRON_SECRET", "")

if not FIELD_ENCRYPTION_KEYS:  # noqa: F405
    raise ImproperlyConfigured("Set FIELD_ENCRYPTION_KEYS to one or more comma-separated Fernet keys.")

# --- Startup guards: refuse unsafe production configuration (audit M2, H2, H3, H1) ---

# M2: keys that appear in this repository (dev/test settings, old .env.example, CI) are public.
# Stored as SHA-256 so the keys themselves are not repeated here.
PUBLIC_SAMPLE_FERNET_KEY_SHA256 = {
    "45f6158fdad9490e3d0a040593e06a139706429da9167e09dab6b17fce225a91",  # dev.py / test.py / old .env.example
    "72ad185b91a49caf21934eaf525525c4db55fa75cbd495c5d34c29d5f7cd8c67",  # old CI deploy check
}
if any(
    hashlib.sha256(k.encode()).hexdigest() in PUBLIC_SAMPLE_FERNET_KEY_SHA256
    for k in FIELD_ENCRYPTION_KEYS  # noqa: F405
):
    raise ImproperlyConfigured(
        "FIELD_ENCRYPTION_KEYS contains a sample key published in the repository. Generate a new one with: "
        'python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"'
    )

# H2: a fixed OTP is a password. Refuse guessable or published codes (e.g. the old reviewer code 123456).
WEAK_OTP_CODES = {"123456", "654321", "000000", "111111", "123123", "112233", "121212", "999999", "012345"}
for _phone, _code in OTP_TEST_NUMBERS.items():  # noqa: F405
    if len(_code) < 6 or _code in WEAK_OTP_CODES or len(set(_code)) < 4:
        raise ImproperlyConfigured(
            f"OTP_TEST_NUMBERS code for {_phone[:5]}... is guessable. Use 6+ digits with at least 4 different digits, "
            "keep it out of the repository, and give it to store reviewers only in the review notes."
        )

# H3: production disk is ephemeral (Render, Cloud Run). Without a bucket, job photos are lost on restart.
if not MEDIA_BUCKET and os.environ.get("ALLOW_LOCAL_MEDIA", "").lower() != "true":
    raise ImproperlyConfigured(
        "Set MEDIA_BUCKET (and MEDIA_S3_*) so photos and PDFs survive restarts, "
        "or set ALLOW_LOCAL_MEDIA=true only for a throwaway demo."
    )

# H1: the console provider sends nothing. Phone OTP stays off until a real SMS provider is configured.
if SMS_PROVIDER.endswith("ConsoleSmsProvider"):  # noqa: F405
    PHONE_OTP_ENABLED = False
