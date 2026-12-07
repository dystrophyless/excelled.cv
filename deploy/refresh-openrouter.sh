#!/usr/bin/env bash
{ set +x; } 2>/dev/null
set -euo pipefail
umask 077

app_dir=/opt/novio
data_dir=/var/lib/novio
env_file=$data_dir/runtime.env
compose_file=$app_dir/compose.yaml

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

usage() {
  fail 'Usage: refresh-openrouter.sh apply AWS_REGION CHECKED_COMPOSE_FILE | rollback SNAPSHOT_DIR | check'
}

compose() (
  unset OPENROUTER_API_KEY SCALEDOWN_API_KEY
  set -a
  # shellcheck disable=SC1090
  source "$1"
  set +a
  export NOVIO_DATA_DIR="$data_dir" NOVIO_IMAGE="$image"
  local file=$2
  shift 2
  docker compose --project-directory "$app_dir" --project-name novio --file "$file" "$@"
)

check_key() {
  local name
  for name in OPENROUTER_API_KEY SCALEDOWN_API_KEY; do
    if ! compose "$env_file" "$compose_file" exec -T api python -c \
        'import os, sys; sys.exit(0 if os.environ.get(sys.argv[1]) else 1)' "$name" >/dev/null 2>&1; then
      fail "Could not confirm $name in the running API container."
    fi
  done
  printf '%s\n' 'OPENROUTER_API_KEY and SCALEDOWN_API_KEY are present in the running API container.'
}

fetch_key() {
  # $1 region, $2 parameter name; prints the value only to the caller's capture.
  aws ssm get-parameter --region "$1" --no-cli-pager --name "$2" --with-decryption     --query 'Parameter.Value' --output text 2>/dev/null
}

mode=${1:-}
case "$mode" in
  apply) [[ $# == 3 ]] || usage ;;
  rollback) [[ $# == 2 ]] || usage ;;
  # Checks key presence only; routing is bundled in the API image.
  check) [[ $# == 1 ]] || usage ;;
  *) usage ;;
esac
[[ $EUID == 0 ]] || fail 'Run as root on the Novio EC2 instance.'
mountpoint -q "$data_dir" || fail 'The retained data volume is not mounted.'
# Shared with pull-release.sh; keep the descriptor open through installation and checks.
exec 9>>/run/novio-deploy.lock
flock -x 9
read -r image < "$data_dir/active-image"
[[ "$image" =~ ^novio:asset-[0-9]+$ ]] || fail 'No valid active release image.'

if [[ "$mode" == check ]]; then
  check_key
  exit 0
fi

# Keep the release timer stopped during manual maintenance (including rollback).
for unit in novio-deploy.timer novio-deploy.service; do
  state=$(systemctl show --property=ActiveState --value "$unit")
  [[ "$state" == inactive || "$state" == failed ]] || fail "Wait until $unit is inactive."
done

next_env=$(mktemp "$data_dir/.runtime.env.XXXXXXXX")
next_compose=''
trap 'rm -f -- "$next_env" "$next_compose"' EXIT
next_compose=$(mktemp "$app_dir/.compose.XXXXXXXX.yaml")
if [[ "$mode" == apply ]]; then
  install -m 0640 -- "$3" "$next_compose"
  grep -Fq 'OPENROUTER_API_KEY: ${OPENROUTER_API_KEY:-}' "$next_compose" || fail 'Use the updated deployment compose file.'
  grep -Fq 'SCALEDOWN_API_KEY: ${SCALEDOWN_API_KEY:-}' "$next_compose" || fail 'Use the updated deployment compose file.'
  # Fetch both before touching anything so a missing parameter changes nothing.
  if ! key=$(fetch_key "$2" /novio/production/openrouter-api-key) ||
      [[ ! "$key" =~ ^sk-or-v1-[a-zA-Z0-9_-]+$ ]]; then
    fail 'Cannot load the OpenRouter SecureString /novio/production/openrouter-api-key; check the region, parameter and instance role.'
  fi
  if ! scaledown_key=$(fetch_key "$2" /novio/production/scaledown-api-key) ||
      [[ ! "$scaledown_key" =~ ^[^[:space:]]+$ ]]; then
    fail 'Cannot load the ScaleDown SecureString /novio/production/scaledown-api-key; check the region, parameter and instance role.'
  fi
  awk '!/^OPENROUTER_API_KEY=/ && !/^SCALEDOWN_API_KEY=/' "$env_file" > "$next_env"
  printf 'OPENROUTER_API_KEY=%s\nSCALEDOWN_API_KEY=%s\n' "$key" "$scaledown_key" >> "$next_env"
  unset key scaledown_key
else
  snapshot=$2
  [[ "$snapshot" =~ ^/var/lib/novio/openrouter-rollback\.[a-zA-Z0-9]{8}$ ]] || fail 'Pass the snapshot path reported by apply.'
  install -m 0600 -- "$snapshot/runtime.env" "$next_env"
  install -m 0640 -- "$snapshot/compose.yaml" "$next_compose"
fi

compose "$next_env" "$next_compose" config --quiet >/dev/null 2>&1 || fail 'Compose validation failed; installed files unchanged.'
if [[ "$mode" == apply ]]; then
  snapshot=$(mktemp -d "$data_dir/openrouter-rollback.XXXXXXXX")
  install -m 0600 "$env_file" "$snapshot/runtime.env"
  install -m 0600 "$compose_file" "$snapshot/compose.yaml"
  printf 'Rollback snapshot: %s\n' "$snapshot"
fi

mv -f -- "$next_env" "$env_file"
mv -f -- "$next_compose" "$compose_file"
compose "$env_file" "$compose_file" up -d --no-deps --force-recreate --wait --wait-timeout 100 api >/dev/null 2>&1 ||
  fail 'API recreation failed; roll back the configuration before restarting the timer.'

# Keep the smoke check on the existing Caddy listener; do not print the env.
(
  # shellcheck disable=SC1090
  source "$env_file"
  bash "$app_dir/smoke.sh" http://127.0.0.1:18081 "$NOVIO_FRONTEND_ORIGIN"
) || fail 'Deployment smoke failed; roll back the configuration before restarting the timer.'
printf '%s\n' 'Deployment smoke passed.'
if [[ "$mode" == apply ]]; then
  check_key
fi
