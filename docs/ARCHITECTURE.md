# Architecture

LoyaltyAI is one Next.js application and one Express API over PostgreSQL. A worker process drains the message queue and recomputes segments. Each request sets transaction-local tenant variables, and row-level security uses those variables.

```mermaid
flowchart LR
  customer[Customer browser] --> web[Next.js]
  staff[Staff browser] --> web
  web -->|httpOnly cookies| api[Express API]
  api --> pg[(PostgreSQL RLS)]
  worker[Worker] --> pg
  worker --> email[Email provider]
  worker --> wa[WhatsApp Cloud API]
```

The browser never receives access tokens. The Next.js route `app/api/bff` stores them in httpOnly cookies and forwards `Authorization` to Express. Express CORS does not allow credentialed browser calls.

## Tenancy

`loyalty_app` is not a superuser and cannot bypass RLS. `app_private` functions that must see rows across tenants (registration, login, session rotation, the outbound claim queue) are `SECURITY DEFINER` and are not granted to the anonymous Supabase roles. The worker uses `loyalty_worker`, which can claim queued messages and cannot read password hashes.

A customer profile that a business can see is stored on `customer_business_memberships`. The shared `customers` row keeps the phone number only.

## Ledger

`loyalty_balances` is a cache. Every change is a row in `loyalty_ledger`. Ledger rows and completed transactions are append-only. A reversal is a new transaction. Customers cannot insert ledger rows. Purchase requests carry an idempotency key, and the same card and amount inside 20 seconds is rejected unless the employee confirms it.

## Intelligence

Segments are deterministic RFM rules. With fewer than five purchasing customers the scores use fixed thresholds; with five or more they use quintiles inside that business. Churn values from the API set `isHeuristic: true` and `model_version: heuristic-v1`. The optional Python service in `apps/ai` uses the same kind of heuristic until a local scikit-learn file exists. Message generation fills a template from recorded facts. An LLM draft is kept only when every number in it already appears in those facts.

## Folder structure

```text
apps/api        Express API, worker, migrations runner, tests
apps/web        Next.js dashboard, join flow, loyalty card, BFF
apps/ai         Optional FastAPI churn service
supabase/migrations
docs            OpenAPI subset, setup, security, roadmap
certs           Apple and Google credential files, not committed
```

## Data model

```mermaid
erDiagram
  businesses ||--o{ business_users : employs
  businesses ||--o{ customer_business_memberships : hosts
  customers ||--o{ customer_business_memberships : joins
  customer_business_memberships ||--|| loyalty_cards : has
  loyalty_cards ||--|| loyalty_balances : caches
  loyalty_cards ||--o{ loyalty_ledger : records
  businesses ||--o{ transactions : records
  transactions ||--o{ loyalty_ledger : causes
  businesses ||--o{ rewards : offers
  rewards ||--o{ reward_redemptions : redeems
  businesses ||--o{ marketing_campaigns : sends
  businesses ||--o{ automation_rules : configures
  automation_rules ||--o{ automation_executions : runs
  automation_executions ||--o| message_logs : delivers
  businesses ||--|| subscriptions : billed
```
