# Namirims FS owner guide

Run commands from the repository root in Bash. The deployment host needs Docker Compose v2, the existing Traefik proxy on the external `coolify` network, DNS pointing to that proxy, curl and jq. Keep one FS API instance for the in-process event stream and midnight job.

## Private configuration

Create a private root `.env` from `.env.example` if needed. Keep it and the seed input out of Git, build contexts, screenshots and shell history. Use distinct random secrets from a password manager.

| Setting | Value |
| --- | --- |
| `DOMAIN` | Public hostname without a scheme or path |
| `DATABASE_URL` | PostgreSQL URL for user and database `namirims` at `postgres:5432`. URL-encode the password. Put the matching raw password in `secrets/postgres_password` before first startup. |
| `JWT_SECRET` | Random signing secret of at least 32 characters |
| `INTERNAL_API_KEY` | Private shared key matching AE |
| `NODE_ENV`, `DEV_OTP_BYPASS` | Compose sets `production` and `false`. Production refuses bypass. |
| `AE_API_URL` | Required in production. Compose supplies `http://ae-api:8000`. |
| `PORT`, `AE_TIMEOUT_MS`, `COOKIE_NAME` | Direct Node defaults are `4000`, `5000` and `namirims_session`. Keep Compose on port 4000 for proxy and health checks. |

## Bootstrap and deploy

Back up an existing database before migration. Prepare `$HOME/namirims-seed.json` privately with mode 600. Replace every bracketed value and confirm the package details before use. The phone must normalize to 10 to 15 digits starting with 62. Use at least 12 password characters and at most 72 UTF-8 bytes.

```json
{
  "admin": {"phone": "<owner phone>", "full_name": "<owner name>", "password": "<private password>"},
  "packages": [{
    "code": "REGULER", "name": "Reguler", "tier": "reguler",
    "meals_included": 10, "price_idr": 250000,
    "sessions_allowed": ["morning", "afternoon"], "delivery_days": [1, 2, 3, 4, 5, 6, 7]
  }]
}
```

```bash
chmod 600 .env secrets/postgres_password "$HOME/namirims-seed.json"
docker network inspect coolify >/dev/null
docker compose config --quiet
docker compose build fs-api caddy
docker compose up -d --wait postgres
docker compose run --rm -T fs-api npm run db:migrate
docker compose run --rm -T fs-api npm run db:seed < "$HOME/namirims-seed.json"
docker compose up -d --wait fs-api caddy
docker compose ps
origin=https://namirims.raftfeed.dev
scripts/fs-acceptance.sh "$origin"
```

Set `origin` to your actual HTTPS site. Run the checks against Caddy. They expect anonymous 401 responses, public 404 responses for internal paths and the SPA at the root. Seeding skips existing admin phones and package codes. Repeating it will not reset the password or update a price. Securely remove the plaintext input after bootstrap. For later releases skip the seed step unless adding bootstrap records.

## Sign in and connect WhatsApp

Use the seeded phone and password. The current SPA can display preview data, so verify the server session directly. These commands create a private curl session separate from your browser. Run them in a private Bash shell with tracing off.

```bash
jar=$(mktemp)
trap 'rm -f "$jar"' EXIT
api="$origin/api/v1"
read -rp 'Admin phone: ' phone
read -rsp 'Password: ' password
echo
printf '%s' "$password" | jq -Rs --arg phone "$phone" '{phone:$phone,password:.}' |
  curl -fsS -c "$jar" -H 'Content-Type: application/json' --data-binary @- "$api/auth/login" -o /dev/null
unset password phone
curl -fsS -b "$jar" "$api/auth/me" | jq -e '.user.role == "ADMIN"'
curl -fsS -b "$jar" "$api/admin/wa/status" | jq '.status'
```

The FS Compose stack does not start AE or WAHA. Once both are available, request a pairing code privately for the business phone. On that phone open WhatsApp, Linked devices, Link a device, then choose linking with a phone number and enter the code. Never share the code. Recheck status.

```bash
read -rp 'Business phone: ' business
jq -n --arg phone "$business" '{phone_number:$phone}' |
  curl -fsS -b "$jar" -H 'Content-Type: application/json' --data-binary @- "$api/admin/wa/pair-code" | jq -r .code
curl -fsS -b "$jar" "$api/admin/wa/status" | jq '.status'
```

## Demo checklist and recovery

- Run the [demo script](FS_DEMO_SCRIPT.md) on staging with synthetic accounts. Check the catalog, student quota, approval, manifest, audit log, analytics and event stream.
- For health 503, check `docker compose ps` and `docker compose logs --tail=60 fs-api postgres` privately. Verify database credentials and migration completion. Changing the secret file alone cannot rotate an existing database password.
- For 401, repeat login on the same HTTPS host. For 403, check the account role. A public internal response other than 404 requires checking Caddy routing before proceeding.
- For WA 503, check AE reachability, the shared key and WAHA session. Use existing password accounts for manual work while OTP and messages are unavailable. Outbox attempts stop at eight failures.
- For stale approvals reload the draft and review new messages. For blocked skips verify the delivery date and WIB cutoff. Midnight processing runs while the server is up.

End the session after the demo.

```bash
curl -fsS -b "$jar" -X POST "$api/auth/logout" -o /dev/null
rm -f "$jar"
```
