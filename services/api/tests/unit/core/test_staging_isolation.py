"""The staging API refuses to start on anything but its own staging resources (STAGING_PROJECT_REF)."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

from app.core.app_config import validate_staging_isolation

REF = "stgprojectrefabcdefgh"
OTHER = "prdprojectrefabcdefgh"
URL = f"https://{REF}.supabase.co"
POOLER = "aws-0-eu-central-1.pooler.supabase.com"


def _database(user: str, host: str, name: str, query: str = "?sslmode=require") -> str:
    return f"postgresql://{user}:synthetic-password@{host}:5432/{name}{query}"


GOOD = _database(f"valor_app.{REF}", POOLER, "valor_staging")


@pytest.mark.parametrize("database_url", [
    GOOD,
    _database("valor_app", f"db.{REF}.supabase.co", "valor_staging"),
    _database("valor_app", "staging-db.example.test", "valor_staging"),   # a dedicated server, not Supabase
])
def test_a_staging_configuration_starts(database_url: str) -> None:
    validate_staging_isolation(REF, "supabase", URL + "/", database_url, {})


def test_nothing_is_checked_outside_staging() -> None:
    validate_staging_isolation(None, "development", None, _database("postgres", "localhost", "valor"), {"PGHOSTADDR": "x"})


@pytest.mark.parametrize("auth_mode,supabase_url,database_url,environ", [
    ("development", URL, GOOD, {}),
    ("supabase", f"https://{OTHER}.supabase.co", GOOD, {}),
    ("supabase", None, GOOD, {}),
    ("supabase", URL, _database(f"postgres.{OTHER}", POOLER, "valor_staging"), {}),
    ("supabase", URL, _database("postgres", f"db.{OTHER}.supabase.co", "valor_staging"), {}),
    ("supabase", URL, _database(f"postgres.{REF}", POOLER, "postgres"), {}),  # the project's own database
    ("supabase", URL, _database(f"valor_app.{REF}", f"db.{REF}.supabase.co", "valor_staging", "?host=production-db.example.test"), {}),
    ("supabase", URL, GOOD, {"PGHOSTADDR": "203.0.113.7"}),
    ("supabase", URL, "not a url", {}),
])
def test_anything_else_refuses_to_start_without_echoing_values(auth_mode, supabase_url, database_url, environ) -> None:
    with pytest.raises(ValueError, match="Staging isolation check failed") as refused:
        validate_staging_isolation(REF, auth_mode, supabase_url, database_url, environ)

    for secret in (OTHER, "synthetic-password", "production-db", "pooler"):
        assert secret not in str(refused.value)


def test_the_application_settings_apply_the_check_at_import() -> None:
    environment = dict(os.environ, PYTHON_DOTENV_DISABLED="1", STAGING_PROJECT_REF=REF, AUTH_MODE="development")
    result = subprocess.run([sys.executable, "-c", "import app.core.app_config"], env=environment,
                            cwd=str(Path(__file__).resolve().parents[3]), capture_output=True, text=True, timeout=60)

    assert result.returncode != 0 and "Staging isolation check failed: AUTH_MODE must be supabase." in result.stderr
