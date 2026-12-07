# Novio deployment

GitHub Actions tests the FastAPI API against PostgreSQL, runs frontend lint and Playwright, and starts the API image with the production Docker Compose settings. Only a successful run on `main` publishes the tested API image to the rolling `aws-deploy` prerelease. Its OCI revision label records the source commit.

1. Link the GitHub repository in Vercel with the Vite preset, root directory `frontend`, and production branch `main`. Identify the public production HTTPS URL.
2. In AWS Stockholm, create the SecureString parameters `/novio/production/resend-api-key`, `/novio/production/openrouter-api-key` and `/novio/production/scaledown-api-key` with the standard `aws/ssm` key. Enter the keys in the AWS console, not a shell command. Upload [aws.yaml](aws.yaml) in the CloudFormation console. Supply the Git SHA containing the bootstrap scripts, a current Amazon Linux 2023 x86_64 AMI ID of the region as `Ami` (there is no default; changing `Ami` later replaces the server), and the Vercel URL as `FrontendOrigin`, without a trailing slash. Acknowledge the scoped IAM role, which also carries `AmazonSSMManagedInstanceCore`: use Session Manager for a root shell on the instance, there is no SSH. The default Resend sender has recipient restrictions.
3. Set `NOVIO_API_ORIGIN` in Vercel's production environment to the stack's `Url` output. Deploy the frontend. Confirm a direct SPA route loads and check the proxy with `bash deploy/smoke.sh https://VERCEL_HOST https://VERCEL_HOST`. Check sign-in and a CV upload with a test account.

Set `OPENROUTER_API_KEY` securely in the Compose environment to enable matching sentences; leave it empty to disable AI.

API requests use the frontend origin through the Vercel rewrite. Keep the production backend variable scoped to production. A Vercel preview without a backend can display the SPA and returns HTTP 503 for API requests.

EC2 stores PostgreSQL (including CVs), credentials, and TLS state on retained encrypted EBS. A systemd timer checks for releases every five minutes, verifies the asset's SHA-256, runs schema upgrades, and replaces the application containers. A failed startup or smoke check restores the previous image and skips the failed asset. Publish a corrected asset to retry. Schema changes need to stay compatible with the previous image during a release. EC2's system log includes deployment diagnostics.

CloudFormation parameters such as `BootstrapRevision`, `FrontendOrigin` and `ResendFromEmail` are first-boot settings. Updating CloudFormation parameters alone does not rerun cloud-init on the live instance. GitHub Actions needs no AWS keys.

## OpenRouter rollout on an existing stack

Owner decision 2026-12-05 after Sail Research returned 429 (`ttft_deadline_guard`): OpenRouter tries only `deepinfra/fp8`, `pareto-inference/fp8`, `tenstorrent/fp8`, in order, with ZDR and data collection denied. The API image bundles the route asset and $0.10/$0.40 per million prompt/completion caps. Deployment injects only the key.

1. In the stack's region, create `/novio/production/openrouter-api-key` as a SecureString with the standard `aws/ssm` key in the AWS console. Do not include the value in a terminal command, deployment parameter, or ticket.
2. Update IAM through a CloudFormation change set. Use a copy of the template **currently deployed** and add only the `fetch-novio-openrouter-key` policy from [aws.yaml](aws.yaml) under `InstanceRole.Properties.Policies`. Keep all existing parameters and UserData unchanged. Execute only if the change set modifies `InstanceRole` without replacement and does not change `Server` or `DataVolume`. The new checked-in template is for fresh bootstrap; neither the IAM update nor the image pull refreshes files in `/opt/novio`.
3. On the existing EC2 instance, use a root session without shell tracing. Use the full, reviewed release commit SHA containing this rollout. Schedule a short maintenance window: the script recreates only `api` on the current image, which interrupts in-flight API requests. It does not restart PostgreSQL or remount or replace EBS.

   ```bash
   set +x
   revision=REPLACE_WITH_REVIEWED_FULL_COMMIT_SHA
   region=eu-north-1  # use the stack's region
   stage=$(mktemp -d)
   (
     set -e
     [[ "$revision" =~ ^[0-9a-f]{40}$ ]]
     for name in compose.yaml pull-release.sh refresh-openrouter.sh; do
       curl --fail --silent --show-error --retry 4 --output "$stage/$name" \
         "https://raw.githubusercontent.com/dystrophyless/excelled.cv/$revision/deploy/$name"
     done
   )
   ```

   Once the downloads have succeeded:

   ```bash
   systemctl stop novio-deploy.timer
   # Wait for any in-progress deployment to finish; don't stop the service mid-upgrade.
   systemctl show -p ActiveState --value novio-deploy.service
   # Once the service is inactive, install both scripts so both take the shared lock.
   (
     set -e
     install -m 0750 "$stage/pull-release.sh" /opt/novio/pull-release.sh
     install -m 0750 "$stage/refresh-openrouter.sh" /opt/novio/refresh-openrouter.sh
     bash /opt/novio/refresh-openrouter.sh apply "$region" "$stage/compose.yaml"
   )
   ```

   Run `apply` only after downloads succeed and the service is no longer active or transitioning. It fetches the key using the instance role, validates the staged compose quietly, records a root-only rollback snapshot on encrypted EBS, and updates `compose.yaml` and `runtime.env`. It then runs `smoke.sh` through the private Caddy listener and checks only that the running container has a non-empty key. Record the printed snapshot path (not its contents). If any check fails after installation, roll back before restarting the timer.
4. On success, `systemctl enable --now novio-deploy.timer` to resume normal release updates. After the intended image is serving, run `bash /opt/novio/refresh-openrouter.sh check` on EC2. From outside EC2, run `bash deploy/smoke.sh https://VERCEL_HOST https://VERCEL_HOST` and test one wording request with invented data through the deployed frontend. The catalog smoke and presence check alone do not verify a real wording request or the long-request budget. Remove the temporary staged copies when finished.

### Rotation and rollback

- **Rotate:** Keep the old provider key valid until the new one is verified. Overwrite the SecureString in the AWS console, then stop the timer and wait for the deploy service as above. Run `bash /opt/novio/refresh-openrouter.sh apply "$region" /opt/novio/compose.yaml` to fetch the new version and recreate the API. Resume the timer after checks pass. Verify wording through the frontend before revoking the old key.
- **Roll back:** With the timer stopped and the deploy service idle, run `bash /opt/novio/refresh-openrouter.sh rollback /var/lib/novio/openrouter-rollback.REPLACE_ME` using the path printed by the failed `apply`. This restores the previous compose and runtime env and recreates the API on the current image; it does not revert an image, schema, IAM, or SSM. The first rollout's snapshot intentionally has no OpenRouter key, so AI feedback and wording will be unavailable. After a rotation, a snapshot may contain an older key: use it only if still valid and not compromised, and restore the intended SSM value independently in the AWS console before another `apply`. Restart the timer after smoke passes. Delete stale snapshots after acceptance; they contain credentials. Never print `runtime.env`, inspect the container's environment, enable `bash -x`, or run an unredacted `docker compose config` on the live host.

## ScaleDown key on an existing stack

CV skill search needs `SCALEDOWN_API_KEY` in the API container; without it `Find skills` answers 503 `analysis_unavailable`. The rollout mirrors the OpenRouter one, and the same script now handles both keys.

1. In the stack's region, create `/novio/production/scaledown-api-key` as a SecureString with the standard `aws/ssm` key in the AWS console. Do not put the value in a terminal command, parameter or ticket.
2. Update IAM through a change set on a copy of the template **currently deployed**: add only the `fetch-novio-scaledown-key` policy from [aws.yaml](aws.yaml) under `InstanceRole.Properties.Policies`, with the exact parameter ARN. Execute only if the sole change is Modify `InstanceRole` without replacement; `Server` and `DataVolume` must not change.
3. Open a root shell with Session Manager (Systems Manager, Session Manager; no SSH). Download `compose.yaml`, `pull-release.sh` and `refresh-openrouter.sh` from the reviewed full commit SHA into a staging directory as in the OpenRouter steps. Then `systemctl stop novio-deploy.timer`, wait until `novio-deploy.service` is inactive, install both scripts into `/opt/novio` with mode 0750 and run `bash /opt/novio/refresh-openrouter.sh apply "$region" "$stage/compose.yaml"`.
4. `apply` fetches both keys before changing anything. If either parameter is missing or unreadable it stops and names the parameter path (never the value), leaving files and containers untouched. Otherwise it takes one rollback snapshot, writes both keys to `runtime.env`, recreates only `api` once and runs the smoke check. Resume the timer with `systemctl enable --now novio-deploy.timer`, then run `bash /opt/novio/refresh-openrouter.sh check`, which confirms both keys are non-empty in the running container. Finally try "Find skills" with an invented CV through the frontend. Rollback and rotation work as above and cover both keys; a snapshot taken before this rollout has no ScaleDown key.

### Request timeouts

- From Vercel, `/api/*` is an external rewrite to the EC2 HTTPS origin. There is no timeout setting for that rewrite in this repository. The Vercel edge budget is managed externally and must allow more than the application's 120 s wording deadline to leave time for the request and response. Verify before rollout; a fast successful request is not proof that the near-deadline path works.
- AWS sends traffic straight to Caddy on EC2 via an Elastic IP (no load balancer). Caddy uses a 3 s upstream connect timeout by default, with no response-header, upstream read/write, or server write timeout configured. Uvicorn has no active request deadline; its default 5 s keep-alive timeout applies only between requests.
- Profile analysis runs for at most 330 s in the API process; `POST /runs` returns 202 and the browser polls, so no proxy request must stay open for 330 s. `POST /refinements` waits synchronously for up to 120 s. Compose health checks, deploy waits, and smoke curl limits do not govern either handler.
