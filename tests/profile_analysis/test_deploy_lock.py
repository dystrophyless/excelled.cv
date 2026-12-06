"""Guard the deployment scripts' shared, process-lifetime lock protocol."""

from pathlib import Path

import pytest

DEPLOY = Path(__file__).resolve().parents[2] / 'deploy'


@pytest.mark.parametrize(('script', 'first_read', 'last_check'), [
    ('pull-release.sh', 'source /var/lib/novio/runtime.env', 'bash smoke.sh'),
    ('refresh-openrouter.sh', 'read -r image', 'check_key'),
])
def test_deploy_scripts_hold_same_lock_through_checks(script, first_read, last_check):
    lines = (DEPLOY / script).read_text(encoding='utf-8').splitlines()
    # The top-level exec keeps FD 9 open until the script exits (including failures).
    opened = lines.index('exec 9>>/run/novio-deploy.lock')
    locked = lines.index('flock -x 9')
    read = next(i for i, line in enumerate(lines) if line.startswith(first_read))
    checked = max(i for i, line in enumerate(lines) if line.lstrip().startswith(last_check))
    assert opened < locked < read < checked
    assert not any('flock -u' in line or '9>&-' in line for line in lines[locked + 1:])
