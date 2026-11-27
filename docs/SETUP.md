# Setup

PostgreSQL 16 is required. Redis is optional. Docker Compose in the repo starts Postgres and Redis on machines that have Docker.

## Environment

Copy `.env.example` to `.env`. Generate a 32-byte encryption key:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Put it in `INTEGRATION_ENCRYPTION_KEY`. Use different JWT secrets before any shared deployment. Do not commit `.env`.

Local defaults expect:

- `DATABASE_ADMIN_URL` as the Postgres superuser, used only by migrations and `admin:create`.
- `DATABASE_URL` as `loyalty_app`.
- `APP_DB_PASSWORD` applied to `loyalty_app` and `loyalty_worker`.

```powershell
npm install
npm run migrate
npm run dev
```

The web app is http://localhost:3000. The API is http://localhost:4000.

## Test database

```powershell
$env:DATABASE_URL='postgresql://loyalty_app:loyalty_app_dev@localhost:5432/loyaltyai_test'
npm run migrate
npm test
```

Unset `DATABASE_URL` afterward so `npm run dev` uses the application database from `.env`.

## Platform admin

```powershell
$env:PLATFORM_ADMIN_EMAIL='admin@example.com'
$env:PLATFORM_ADMIN_PASSWORD='a-long-password'
$env:PLATFORM_ADMIN_NAME='Platform Admin'
npm run admin:create
```

Sign in at http://localhost:3000/admin.

## Credentials that are still required

| Capability | What to set | Current behavior without it |
| --- | --- | --- |
| WhatsApp send | Per-business Cloud API token in Integrations, plus `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` | Message is marked failed with `whatsapp_not_configured` |
| WhatsApp webhook | The same app secret | Signature check rejects the body |
| Production SMS | A real SMS provider. `SMS_PROVIDER=console` is refused in production | Phone verification returns 503 when required |
| Email delivery | `EMAIL_PROVIDER=resend` or `smtp` and that provider's credentials | `console` logs the message and marks it sent |
| LLM copy | `LLM_API_KEY` | Drafts use the verified template |
| Apple Wallet | Pass type id, team id, signer cert, key, and WWDR cert under `certs/` | Web card works. Pass signing is not offered |
| Google Wallet | Issuer id and service-account JSON path | Web card works |
| Card checkout | `PAYMENT_PROVIDER=stripe` and a tested secret | Checkout returns 503, or 501 if a key is present but untested |
| File storage | Supabase URL and a storage service-role key | Logos stay as HTTPS URLs you paste |
| BullMQ | `REDIS_URL` | The worker polls Postgres every minute |
| Python model | `pip install -r apps/ai/requirements.txt`, then `py -3 -m uvicorn app:app --app-dir apps/ai --port 8000` | The API does not depend on this process |

`UNLOCK_ALL_FEATURES=true` is ignored when `NODE_ENV=production`. Leave it off in production so Starter, Pro, and Business limits apply. Existing Premium and Enterprise rows keep their own limits.
