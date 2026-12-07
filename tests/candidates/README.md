# Candidate tests

Run from the 011 worktree. Set `TEST_DATABASE_URL` to the local `DATABASE_URL`
with the database name replaced by `novio_test` without printing it. Set
`PGOPTIONS` to `-c search_path=w011`, and create `w011` in `novio_test` if it is
missing. Never use `public`: the test fixtures recreate and truncate tables.
Run only one pytest process at a time.

Phase 1 baseline (210 passed):

```powershell
uv run pytest --basetemp=C:\Users\roman\AppData\Local\Temp\claude\s\266351353806\scratchpad\pytest-w011 -p no:cacheprovider tests/matching -q
```
