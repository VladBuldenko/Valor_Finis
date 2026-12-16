"""Alembic and the application engine must read a percent-encoded DATABASE_URL identically (migration safety hardening).

Background: alembic/env.py copies DATABASE_URL into Alembic's ConfigParser, which performs "%" interpolation. A literal "%"
-- the percent-encoding of a reserved character in a user name or password -- used to crash every `alembic` command with
"invalid interpolation syntax", although the application's own engine parsed the same URL correctly. A password that
needs encoding therefore worked for the API and broke the guarded migration runner.

These tests use only throwaway *_test databases and throwaway roles on the local test server, and fake credentials.
"""
import os
import subprocess
import sys
from pathlib import Path
from typing import Dict, Generator
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, text

from tests.integration.financial_rules.test_financial_rules_schema_migration import (
    _admin_engine,
    _create_database,
    _drop_database,
)

API_DIR = Path(__file__).resolve().parents[3]
BASE_REVISION = "9a09da6421ec"

# Reserved characters, all percent-encoded in the URLs below: space, @, /, %, #, :, ?
USER_NAME = "vf pct@role/%#:?"
PASSWORD = "p@ss/w%rd#:? 1"
ENCODED_USER = "vf%20pct%40role%2F%25%23%3A%3F"
ENCODED_PASSWORD = "p%40ss%2Fw%25rd%23%3A%3F%201"


def _alembic(url: str, *args: str) -> subprocess.CompletedProcess:
    environment = {key: value for key, value in os.environ.items() if key != "VF_GUARDED_MIGRATION_FROM"}
    environment["DATABASE_URL"] = url
    return subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=str(API_DIR), env=environment, capture_output=True, text=True, timeout=120,
    )


def test_offline_sql_generation_accepts_percent_encoded_credentials() -> None:
    # Offline mode opens no connection: the URL only has to be readable (nothing listens on port 1).
    url = f"postgresql://{ENCODED_USER}:{ENCODED_PASSWORD}@127.0.0.1:1/never_connected_test"

    result = _alembic(url, "upgrade", "c4d8a2f6e193:b8e2c5d1f739", "--sql")

    assert result.returncode == 0, result.stderr
    assert "ALTER TABLE income ADD COLUMN client_request_id" in result.stdout
    assert "interpolation" not in result.stderr


def test_a_url_without_percent_signs_still_works_offline() -> None:
    result = _alembic("postgresql://plain_user:plain_password@127.0.0.1:1/never_connected_test",
                      "upgrade", "c4d8a2f6e193:b8e2c5d1f739", "--sql")

    assert result.returncode == 0, result.stderr
    assert "ALTER TABLE expenses ADD COLUMN client_request_id" in result.stdout


@pytest.fixture
def encoded_role_database() -> Generator[Dict[str, str], None, None]:
    """A database plus a login role whose NAME and PASSWORD contain every reserved character."""
    suffix = uuid4().hex[:8]
    database = f"vfurl_{suffix}_test"
    role = f"{USER_NAME}{suffix}"
    quoted_role = '"' + role.replace('"', '""') + '"'
    quoted_password = "'" + PASSWORD.replace("'", "''") + "'"
    admin = _admin_engine()
    created_database = False
    try:
        with admin.connect() as connection:
            connection.execute(text(f"CREATE ROLE {quoted_role} LOGIN PASSWORD {quoted_password}"))
        _create_database(database)
        created_database = True
        with admin.connect() as connection:
            connection.execute(text(f'GRANT CONNECT ON DATABASE "{database}" TO {quoted_role}'))
        database_engine = create_engine(admin.url.set(database=database), isolation_level="AUTOCOMMIT")
        try:
            with database_engine.connect() as connection:
                connection.execute(text(f"GRANT CREATE, USAGE ON SCHEMA public TO {quoted_role}"))
        finally:
            database_engine.dispose()
        yield {
            "database": database,
            "url": f"postgresql://{ENCODED_USER}{suffix}:{ENCODED_PASSWORD}@{admin.url.host}:{admin.url.port}/{database}",
        }
    finally:
        if created_database:
            _drop_database(database)
        with admin.connect() as connection:
            connection.execute(text(f"DROP ROLE IF EXISTS {quoted_role}"))
        admin.dispose()


def test_alembic_connects_and_writes_with_a_percent_encoded_user_name_and_password(
    encoded_role_database: Dict[str, str],
) -> None:
    url = encoded_role_database["url"]

    current = _alembic(url, "current")
    assert current.returncode == 0, current.stderr
    assert "interpolation" not in current.stderr

    # A write through the same path: the role really authenticated with the decoded user name and password.
    upgrade = _alembic(url, "upgrade", BASE_REVISION)
    assert upgrade.returncode == 0, upgrade.stderr
    after = _alembic(url, "current")
    assert BASE_REVISION in after.stdout, after.stdout


def test_the_application_engine_receives_the_decoded_credentials_unchanged() -> None:
    url = f"postgresql://{ENCODED_USER}:{ENCODED_PASSWORD}@127.0.0.1:1/never_connected_test"
    program = (
        "from app.db.database_session import engine\n"
        "u = engine.url\n"
        "print(repr(u.username)); print(repr(u.password)); print(u.host, u.port, u.database)\n"
    )
    environment = {key: value for key, value in os.environ.items()}
    environment["DATABASE_URL"] = url

    result = subprocess.run([sys.executable, "-c", program], cwd=str(API_DIR), env=environment,
                            capture_output=True, text=True, timeout=60)

    assert result.returncode == 0, result.stderr
    lines = result.stdout.splitlines()
    assert lines[0] == repr(USER_NAME)
    assert lines[1] == repr(PASSWORD)
    assert lines[2] == "127.0.0.1 1 never_connected_test"
