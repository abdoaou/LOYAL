# Roadmap

## Done in this workspace

Phase 1 is the local core: schema and RLS, business signup, staff sessions, customer registration, stamp and points programs, purchases, redemption, reversal, owner dashboard metrics from SQL, CRM search, and tenant tests.

Phase 2 is the engagement layer that can run without vendor accounts: campaign drafts, approval, preview, launch into the queue, automation rules, console email, and honest disabled states for WhatsApp, wallets, SMS, and payments.

Phase 3 is the intelligence layer that does not pretend to be a trained model: RFM segments with reasons, heuristic churn, behavior summaries, recommendations, and template messages that refuse unknown numbers.

## Not done

- A trained scikit-learn model. `apps/ai` loads one only after you place `churn_model.joblib` beside it, and only after you have labeled history.
- Live WhatsApp template delivery, Apple and Google pass signing, and Stripe checkout. The code stops at the missing credential.
- Native-app geofencing. The location tables are ready. A website cannot do continuous background geofences.
- Supabase Storage uploads.
- End-to-end browser tests. The API suite is automated. The web app is typechecked and exercised manually.
