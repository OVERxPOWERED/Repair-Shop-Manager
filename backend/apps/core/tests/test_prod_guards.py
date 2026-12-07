"""
Production settings refuse unsafe configuration at startup (audit M2, H2, H3) and
phone OTP fails loudly when no real SMS provider is configured (audit H1).

Settings modules are evaluated once per process, so the prod checks run in a subprocess.
"""

import os
import subprocess
import sys
from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from rest_framework.test import APIClient

BACKEND_DIR = Path(__file__).resolve().parents[3]
PUBLIC_KEY = "z0Tw0E-Yel8Nh9WgdNz1bs-5N5XAo9dQWVi8VeeYZ-U="


def _good_env(**overrides):
    env = {
        "PATH": os.environ.get("PATH", ""),
        "DJANGO_SETTINGS_MODULE": "config.settings.prod",
        "SECRET_KEY": "x" * 60,
        "ALLOWED_HOSTS": "api.example.com",
        "DATABASE_URL": "postgres://u:p@localhost:5432/db",
        "FIELD_ENCRYPTION_KEYS": Fernet.generate_key().decode(),
        "MEDIA_BUCKET": "media",
    }
    env.update(overrides)
    return {k: v for k, v in env.items() if v is not None}


def _load_prod(env):
    code = (
        "import django; django.setup(); from django.conf import settings; "
        "print('PHONE_OTP', settings.PHONE_OTP_ENABLED)"
    )
    return subprocess.run(
        [sys.executable, "-c", code], cwd=BACKEND_DIR, env=env, capture_output=True, text=True, timeout=60
    )


def test_good_prod_config_starts_with_phone_otp_off_on_console_sms():
    r = _load_prod(_good_env())
    assert r.returncode == 0, r.stderr
    assert "PHONE_OTP False" in r.stdout


def test_real_sms_provider_enables_phone_otp():
    r = _load_prod(_good_env(SMS_PROVIDER="apps.messaging.providers.msg91.Msg91SmsProvider"))
    assert r.returncode == 0, r.stderr
    assert "PHONE_OTP True" in r.stdout


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"FIELD_ENCRYPTION_KEYS": PUBLIC_KEY}, "sample key published"),
        ({"OTP_TEST_NUMBERS": "+919999999999:123456"}, "guessable"),
        ({"OTP_TEST_NUMBERS": "+919999999999:112211"}, "guessable"),
        ({"MEDIA_BUCKET": None}, "MEDIA_BUCKET"),
    ],
)
def test_unsafe_prod_config_refuses_to_start(overrides, message):
    r = _load_prod(_good_env(**overrides))
    assert r.returncode != 0
    assert "ImproperlyConfigured" in r.stderr
    assert message in r.stderr


def test_local_media_allowed_only_when_explicit():
    r = _load_prod(_good_env(MEDIA_BUCKET=None, ALLOW_LOCAL_MEDIA="true"))
    assert r.returncode == 0, r.stderr


def test_strong_reviewer_code_is_accepted():
    r = _load_prod(_good_env(OTP_TEST_NUMBERS="+919999999999:582917"))
    assert r.returncode == 0, r.stderr


@pytest.mark.django_db
def test_phone_otp_disabled_fails_loudly_for_real_numbers(settings):
    settings.PHONE_OTP_ENABLED = False
    r = APIClient().post("/api/v1/auth/otp/send/", {"phone": "+919876543210"}, format="json")
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "otp.sms_unavailable"


@pytest.mark.django_db
def test_phone_otp_disabled_still_allows_reviewer_number(settings):
    settings.PHONE_OTP_ENABLED = False
    r = APIClient().post("/api/v1/auth/otp/send/", {"phone": "+919999999999"}, format="json")
    assert r.status_code == 200
