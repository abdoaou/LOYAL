# Security

## Controls in this build

- Passwords are bcrypt hashes. They are not selected by `loyalty_app`.
- Staff and customer sessions are short-lived JWTs plus hashed refresh tokens. The browser stores them only in httpOnly cookies.
- Every staff and customer query runs inside a transaction that sets `app.business_id` and the actor role. Policies are forced, including for the table owner.
- Cross-tenant reads are denied by those policies. Integration tests register two businesses and check that the second cannot list the first business's customers or post against its card.
- Customers cannot call purchase, redemption, or adjustment routes.
- QR codes contain an opaque card token. The token is revocable by card status. It does not contain a name, phone number, or email.
- Loyalty math runs on the server from the stored program. The client does not submit a new balance.
- Idempotency keys stop a retried purchase from earning twice. A second different key for the same amount within 20 seconds returns 409 unless the employee confirms it.
- WhatsApp webhooks are checked with HMAC-SHA256 when `WHATSAPP_APP_SECRET` is set. Access tokens are encrypted with AES-256-GCM and are not returned to the browser.
- Marketing email includes an unsubscribe link. Automations skip customers who have not opted in.
- Rate limits cover login, public registration, and writes. Helmet sets the API security headers.
- The API refuses to start as a superuser unless `ALLOW_SUPERUSER_DB=true`.

## Risks that remain

- Local `.env` secrets are only as safe as the machine. Rotate them before a shared deployment.
- `EMAIL_PROVIDER=console` marks a message sent after writing it to the log. That is a development provider, not delivery.
- Checkout is intentionally disabled. A platform admin can change a plan with `set_subscription_plan`. That is an operator action, not a payment.
- Wallet passes are not signed. Do not tell customers that Add to Apple Wallet or Google Wallet works.
- The Python service has no authentication. Keep it on localhost. The Node API does not call it yet.
- Background geofencing is not implemented. Location fields are stored only when a customer opts in or an owner saves a shop address.
- Supabase `service_role` bypasses RLS. Do not use it for request queries. It is reserved for a future storage upload and is unset here.
- Backups are not automated in this repository. Take PostgreSQL backups before production use.

## Production checklist

Use TLS, a non-superuser database URL, unique JWT secrets, a unique encryption key, `UNLOCK_ALL_FEATURES` unset, `SMS_PROVIDER` empty or a real provider, and webhook secrets for WhatsApp before exposing the API.
