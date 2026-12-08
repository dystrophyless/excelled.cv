# Application tests

Run the approved `pt012.sh` launcher. It runs from the 012 worktree with
`TEST_DATABASE_URL` pointing to `novio_test` and `PGOPTIONS=-c search_path=w012`.
Create `w012` in `novio_test` if it does not exist. The fixtures recreate and
truncate tables only after checking the live database and search path. Do not
run pytest concurrently or use `public` or another worktree's schema.

T001 baseline (Git Bash):

```bash
bash C:/Users/roman/AppData/Local/Temp/claude/s/266351353806/scratchpad/pt012.sh tests/candidates -q
```
