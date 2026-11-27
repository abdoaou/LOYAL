# What to do next

The app already runs on local Postgres. You do not need a vendor key to keep building. Keys only turn on email, WhatsApp, wallets, and payments.

## Do this on your machine

- [ ] Start the app from the project folder: `npm run dev`, then open http://localhost:3000
- [ ] Sign in as `harbor.lane.demo@example.com` / `correct-horse-battery` and record one more purchase so you know the card still updates
- [ ] Create the platform admin (no outside account). In PowerShell, from the project folder:

```powershell
$env:PLATFORM_ADMIN_EMAIL='your-email@example.com'
$env:PLATFORM_ADMIN_PASSWORD='a-password-at-least-10-characters'
$env:PLATFORM_ADMIN_NAME='Your Name'
npm run admin:create
```

Then sign in at http://localhost:3000/admin

- [ ] Keep `.env` private. It already has local JWT secrets and `INTEGRATION_ENCRYPTION_KEY`. Do not commit it. Replace those three values before anyone else uses this machine or you deploy.
- [ ] Leave `UNLOCK_ALL_FEATURES=true` only while you are developing. It is ignored in production.

## Keys worth getting first

Put each value in `.env` in the project root, then restart `npm run dev`.

- [ ] **Email (do this first).** Create a free account at https://resend.com, verify a domain or use their test sender, and copy the API key.
  - `EMAIL_PROVIDER=resend`
  - `RESEND_API_KEY=` the key
  - `EMAIL_FROM=` an address Resend allows, such as `LoyaltyAI <noreply@yourdomain.com>`
  - Without this, messages are only written to the API log and marked sent.
- [ ] **LLM copy (optional).** Create an API key at https://platform.openai.com/api-keys
  - `LLM_API_KEY=` the key
  - Leave `LLM_BASE_URL` and `LLM_MODEL` as they are unless you use another provider
  - Without it, Insights still drafts messages from the template. The model is not allowed to invent discounts.

## Keys you can start, but they take longer

- [ ] **WhatsApp.** In Meta Business Suite, create a WhatsApp Business app and a phone number, then:
  - In `.env`: `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` (you invent the verify token; Meta must be given the same string)
  - In the dashboard, Integrations: phone number ID, business account ID, and the access token. The token is encrypted and is not sent back to the browser.
  - In Meta, submit a message template with exactly one text body variable. Put that template name on the campaign or automation.
  - Point Meta's webhook at `https://your-public-host/api/v1/webhooks/whatsapp`. Localhost will not receive webhooks until you have a public URL.
- [ ] **Stripe.** Create a test secret key at https://dashboard.stripe.com/test/apikeys
  - `PAYMENT_PROVIDER=stripe`
  - `STRIPE_SECRET_KEY=`
  - `STRIPE_WEBHOOK_SECRET=` after you create a webhook
  - Checkout still returns "not tested" until the webhook and price mapping are finished. A test key does not turn charging on.
- [ ] **Apple Wallet.** Apple Developer account. You need a Pass Type ID, Team ID, the pass certificate, the private key, and Apple's WWDR certificate. Put the files in `certs/` and set `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID`, `APPLE_PASS_CERT_PATH`, `APPLE_PASS_KEY_PATH`, `APPLE_WWDR_CERT_PATH`.
- [ ] **Google Wallet.** Google Wallet issuer account plus a service-account JSON file. Set `GOOGLE_WALLET_ISSUER_ID` and `GOOGLE_WALLET_SERVICE_ACCOUNT_PATH`.
- [ ] **Logo uploads.** A Supabase project. Set `SUPABASE_URL`, `SUPABASE_STORAGE_SERVICE_ROLE_KEY`, and keep `SUPABASE_STORAGE_BUCKET=business-assets`. Do not use that service-role key for normal database queries. Until this exists, paste an `https://` logo URL in settings.

## Skip for now

- [ ] **SMS keys.** The code only supports `SMS_PROVIDER=console`, and that is refused in production. Buying a Twilio key will not send texts until that provider is written.
- [ ] **Redis.** Optional. Without `REDIS_URL`, the worker already polls Postgres every minute.
- [ ] **A trained churn model.** There is no accuracy claim to unlock. `apps/ai` only loads `churn_model.joblib` after you have real labeled history.
- [ ] **Background geofencing.** A website cannot do it. Location fields are only for a shop address and a customer's opt-in.

The web loyalty card, QR join, stamps, points, purchases, and dashboard already work with zero of the keys above.
