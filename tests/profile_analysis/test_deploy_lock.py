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


def test_scaledown_key_is_wired_through_deploy():
    compose = (DEPLOY / 'compose.yaml').read_text(encoding='utf-8')
    assert 'SCALEDOWN_API_KEY: ${SCALEDOWN_API_KEY:-}' in compose
    aws = (DEPLOY / 'aws.yaml').read_text(encoding='utf-8')
    assert 'PolicyName: fetch-novio-scaledown-key' in aws
    assert ("Resource: !Sub 'arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}"
            ":parameter/novio/production/scaledown-api-key'") in aws
    assert '/novio/production/scaledown-api-key --with-decryption' in aws
    assert '/^SCALEDOWN_API_KEY=/d' in aws
    assert "Ami:\n    Type: AWS::EC2::Image::Id\n" in aws
    assert 'Default: /aws/service' not in aws
    assert "arn:${AWS::Partition}:iam::aws:policy/AmazonSSMManagedInstanceCore" in aws
    assert 'ManagedPolicyArns:' in aws


def test_refresh_script_handles_both_keys():
    script = (DEPLOY / 'refresh-openrouter.sh').read_text(encoding='utf-8')
    assert 'for name in OPENROUTER_API_KEY SCALEDOWN_API_KEY' in script
    assert '/novio/production/openrouter-api-key' in script
    assert '/novio/production/scaledown-api-key' in script
    assert "SCALEDOWN_API_KEY: ${SCALEDOWN_API_KEY:-}" in script
    assert "printf 'OPENROUTER_API_KEY=%s\\nSCALEDOWN_API_KEY=%s\\n'" in script
    # Both parameters are fetched before the snapshot is taken or any file replaced.
    assert script.index('scaledown-api-key') < script.index('mktemp -d "$data_dir/openrouter-rollback')
