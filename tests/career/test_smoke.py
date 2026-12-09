import os

import pytest
from sqlalchemy import text


@pytest.mark.skipif(os.environ.get("TEST_DB_SCHEMA") != "w013", reason="checks the 013 worktree test runner")
async def test_career_uses_isolated_test_schema(db):
    row = (await db.execute(text("SELECT current_database(), current_schema(), current_schemas(false)"))).one()
    assert row == ("novio_test", "w013", ["w013"])
