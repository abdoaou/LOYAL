-- LoyaltyAI core schema.
-- Financial history is append-only. Balances are a cache of the ledger.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS app_private;

CREATE OR REPLACE FUNCTION app_private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (key IN ('owner', 'employee')),
  name text NOT NULL,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  phone_e164 text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_chk CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT users_phone_chk CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);

CREATE UNIQUE INDEX users_email_uidx ON users (lower(email));

CREATE TABLE platform_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_admins_email_chk CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);

CREATE UNIQUE INDEX platform_admins_email_uidx ON platform_admins (lower(email));

CREATE TABLE businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 2 AND 48),
  category text NOT NULL CHECK (category IN (
    'coffee_shop', 'cafe', 'restaurant', 'bakery', 'barbershop', 'gym', 'retail', 'beauty', 'other'
  )),
  country text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  timezone text NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  phone_e164 text,
  email text,
  logo_url text,
  accent_color text NOT NULL DEFAULT '#8d4b32' CHECK (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended')),
  phone_verification_required boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT businesses_phone_chk CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);

CREATE UNIQUE INDEX businesses_slug_uidx ON businesses (slug) WHERE deleted_at IS NULL;

CREATE TABLE business_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  address text,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  geofence_radius_meters integer CHECK (geofence_radius_meters IS NULL OR geofence_radius_meters BETWEEN 50 AND 5000),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT business_locations_coords_chk CHECK (
    (latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL)
  )
);

CREATE INDEX business_locations_business_idx ON business_locations (business_id) WHERE deleted_at IS NULL;

CREATE TABLE business_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  user_id uuid NOT NULL REFERENCES users (id),
  role_id uuid NOT NULL REFERENCES roles (id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX business_users_member_uidx
  ON business_users (business_id, user_id) WHERE deleted_at IS NULL;
CREATE INDEX business_users_user_idx ON business_users (user_id) WHERE deleted_at IS NULL;

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type text NOT NULL CHECK (subject_type IN ('business_user', 'customer', 'platform_admin')),
  subject_id uuid NOT NULL,
  business_id uuid,
  business_user_id uuid,
  customer_id uuid,
  role_key text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent text,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sessions_subject_idx ON sessions (subject_type, subject_id);

CREATE TABLE subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (key IN ('starter', 'business', 'premium', 'enterprise')),
  name text NOT NULL,
  price_cents integer CHECK (price_cents IS NULL OR price_cents >= 0),
  billing_interval text NOT NULL DEFAULT 'month' CHECK (billing_interval IN ('month', 'custom')),
  limits jsonb NOT NULL,
  features jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL UNIQUE REFERENCES businesses (id),
  plan_id uuid NOT NULL REFERENCES subscription_plans (id),
  status text NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled')),
  provider text NOT NULL DEFAULT 'manual' CHECK (provider IN ('manual', 'stripe')),
  provider_customer_id text,
  provider_subscription_id text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 text NOT NULL UNIQUE CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email text,
  first_name text NOT NULL CHECK (char_length(first_name) BETWEEN 1 AND 60),
  last_name text NOT NULL CHECK (char_length(last_name) BETWEEN 1 AND 60),
  birthday date,
  anonymized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_email_chk CHECK (email IS NULL OR email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT customers_birthday_chk CHECK (birthday IS NULL OR birthday <= CURRENT_DATE)
);

CREATE TABLE customer_business_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  first_name text NOT NULL CHECK (char_length(first_name) BETWEEN 1 AND 60),
  last_name text NOT NULL CHECK (char_length(last_name) BETWEEN 1 AND 60),
  email text,
  birthday date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  marketing_opt_in boolean NOT NULL DEFAULT false,
  terms_accepted_at timestamptz NOT NULL,
  privacy_accepted_at timestamptz NOT NULL,
  location_opt_in boolean NOT NULL DEFAULT false,
  preferred_location_id uuid REFERENCES business_locations (id),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_visit_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT memberships_email_chk CHECK (email IS NULL OR email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT memberships_birthday_chk CHECK (birthday IS NULL OR birthday <= CURRENT_DATE)
);

CREATE UNIQUE INDEX memberships_business_customer_uidx
  ON customer_business_memberships (business_id, customer_id) WHERE deleted_at IS NULL;
CREATE INDEX memberships_business_idx
  ON customer_business_memberships (business_id) WHERE deleted_at IS NULL;

CREATE TABLE consent_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  channel text NOT NULL CHECK (channel IN ('marketing', 'email', 'whatsapp', 'location')),
  granted boolean NOT NULL,
  source text NOT NULL CHECK (char_length(source) BETWEEN 2 AND 40),
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX consent_records_customer_idx ON consent_records (business_id, customer_id, created_at DESC);

CREATE TABLE loyalty_programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  type text NOT NULL CHECK (type IN ('stamps', 'points')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  stamps_required integer CHECK (stamps_required IS NULL OR stamps_required BETWEEN 2 AND 50),
  stamps_per_purchase integer NOT NULL DEFAULT 1 CHECK (stamps_per_purchase BETWEEN 1 AND 10),
  min_purchase_cents integer NOT NULL DEFAULT 0 CHECK (min_purchase_cents >= 0),
  points_per_currency_unit numeric(12, 4) CHECK (points_per_currency_unit IS NULL OR points_per_currency_unit > 0),
  points_expiry_days integer CHECK (points_expiry_days IS NULL OR points_expiry_days BETWEEN 7 AND 3650),
  weekday_multiplier_bps jsonb NOT NULL DEFAULT '{}'::jsonb,
  reward_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loyalty_programs_shape_chk CHECK (
    (type = 'stamps' AND stamps_required IS NOT NULL AND reward_name IS NOT NULL)
    OR
    (type = 'points' AND points_per_currency_unit IS NOT NULL)
  )
);

CREATE UNIQUE INDEX loyalty_programs_one_active ON loyalty_programs (business_id) WHERE status = 'active';

CREATE TABLE loyalty_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  membership_id uuid NOT NULL REFERENCES customer_business_memberships (id),
  program_id uuid NOT NULL REFERENCES loyalty_programs (id),
  public_token text NOT NULL UNIQUE CHECK (char_length(public_token) BETWEEN 20 AND 80),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX loyalty_cards_membership_uidx ON loyalty_cards (membership_id);

CREATE TABLE loyalty_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  card_id uuid NOT NULL UNIQUE REFERENCES loyalty_cards (id),
  points_balance integer NOT NULL DEFAULT 0 CHECK (points_balance >= 0),
  stamps_balance integer NOT NULL DEFAULT 0 CHECK (stamps_balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  sku text,
  price_cents integer NOT NULL CHECK (price_cents >= 0 AND price_cents <= 100000000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX products_business_idx ON products (business_id) WHERE deleted_at IS NULL;

CREATE TABLE rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  program_id uuid NOT NULL REFERENCES loyalty_programs (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  description text,
  cost_points integer CHECK (cost_points IS NULL OR cost_points > 0),
  cost_stamps integer CHECK (cost_stamps IS NULL OR cost_stamps > 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rewards_cost_chk CHECK (cost_points IS NOT NULL OR cost_stamps IS NOT NULL)
);

CREATE INDEX rewards_business_idx ON rewards (business_id) WHERE active;

CREATE TABLE transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  location_id uuid REFERENCES business_locations (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  membership_id uuid NOT NULL REFERENCES customer_business_memberships (id),
  card_id uuid NOT NULL REFERENCES loyalty_cards (id),
  employee_user_id uuid REFERENCES users (id),
  program_id uuid NOT NULL REFERENCES loyalty_programs (id),
  type text NOT NULL CHECK (type IN ('purchase', 'reversal', 'redemption', 'adjustment', 'expiration')),
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'reversed')),
  amount_cents integer NOT NULL CHECK (amount_cents >= 0 AND amount_cents <= 100000000),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 80),
  source text NOT NULL CHECK (source IN ('qr', 'manual', 'system')),
  reversal_of_id uuid REFERENCES transactions (id),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz
);

CREATE UNIQUE INDEX transactions_idempotency_uidx ON transactions (business_id, idempotency_key);
CREATE UNIQUE INDEX transactions_one_reversal_uidx ON transactions (reversal_of_id) WHERE reversal_of_id IS NOT NULL;
CREATE INDEX transactions_business_created_idx ON transactions (business_id, created_at DESC);
CREATE INDEX transactions_card_created_idx ON transactions (card_id, created_at DESC);

CREATE TABLE transaction_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  transaction_id uuid NOT NULL REFERENCES transactions (id),
  product_id uuid REFERENCES products (id),
  name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 1000),
  unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents integer NOT NULL CHECK (line_total_cents >= 0)
);

CREATE INDEX transaction_items_tx_idx ON transaction_items (transaction_id);

CREATE TABLE loyalty_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  card_id uuid NOT NULL REFERENCES loyalty_cards (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  transaction_id uuid REFERENCES transactions (id),
  redemption_id uuid,
  entry_type text NOT NULL CHECK (entry_type IN ('earn', 'redeem', 'expire', 'reverse', 'bonus', 'adjust')),
  points_delta integer NOT NULL,
  stamps_delta integer NOT NULL,
  points_balance_after integer NOT NULL CHECK (points_balance_after >= 0),
  stamps_balance_after integer NOT NULL CHECK (stamps_balance_after >= 0),
  expires_at timestamptz,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 200),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loyalty_ledger_delta_chk CHECK (points_delta <> 0 OR stamps_delta <> 0),
  CONSTRAINT loyalty_ledger_metadata_chk CHECK (octet_length(metadata::text) < 8000)
);

CREATE INDEX loyalty_ledger_card_idx ON loyalty_ledger (card_id, created_at, id);

CREATE TABLE reward_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  reward_id uuid NOT NULL REFERENCES rewards (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  card_id uuid NOT NULL REFERENCES loyalty_cards (id),
  employee_user_id uuid REFERENCES users (id),
  transaction_id uuid REFERENCES transactions (id),
  points_spent integer NOT NULL DEFAULT 0 CHECK (points_spent >= 0),
  stamps_spent integer NOT NULL DEFAULT 0 CHECK (stamps_spent >= 0),
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'reversed')),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz
);

CREATE UNIQUE INDEX reward_redemptions_idempotency_uidx
  ON reward_redemptions (business_id, idempotency_key);

ALTER TABLE loyalty_ledger
  ADD CONSTRAINT loyalty_ledger_redemption_fk
  FOREIGN KEY (redemption_id) REFERENCES reward_redemptions (id);

CREATE TABLE customer_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  location_id uuid REFERENCES business_locations (id),
  transaction_id uuid UNIQUE REFERENCES transactions (id),
  visited_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'purchase' CHECK (source IN ('purchase', 'redemption'))
);

CREATE INDEX customer_visits_business_idx ON customer_visits (business_id, visited_at DESC);

CREATE TABLE customer_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  segment_key text NOT NULL CHECK (segment_key IN (
    'new', 'regular', 'loyal', 'vip', 'at_risk', 'inactive', 'lost'
  )),
  recency_days integer,
  frequency integer NOT NULL,
  monetary_cents integer NOT NULL,
  r_score smallint NOT NULL CHECK (r_score BETWEEN 1 AND 5),
  f_score smallint NOT NULL CHECK (f_score BETWEEN 1 AND 5),
  m_score smallint NOT NULL CHECK (m_score BETWEEN 1 AND 5),
  method text NOT NULL CHECK (method IN ('threshold', 'quintile')),
  reasons jsonb NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, customer_id)
);

CREATE INDEX customer_segments_business_key_idx ON customer_segments (business_id, segment_key);

CREATE TABLE customer_predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  model_key text NOT NULL,
  model_version text NOT NULL,
  churn_probability numeric(6, 4) CHECK (churn_probability IS NULL OR (churn_probability >= 0 AND churn_probability <= 1)),
  risk_category text NOT NULL CHECK (risk_category IN ('low', 'medium', 'high')),
  is_heuristic boolean NOT NULL,
  factors jsonb NOT NULL,
  recommended_action text NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, customer_id, model_key)
);

CREATE TABLE model_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  model_key text NOT NULL,
  sample_size integer NOT NULL,
  holdout_size integer,
  holdout_accuracy numeric(6, 4),
  is_heuristic boolean NOT NULL,
  notes text NOT NULL,
  trained_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE customer_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  author_user_id uuid NOT NULL REFERENCES users (id),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customer_notes_customer_idx ON customer_notes (business_id, customer_id, created_at DESC);

CREATE TABLE message_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid REFERENCES businesses (id),
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp', 'any')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  body text NOT NULL CHECK (char_length(body) BETWEEN 2 AND 1000),
  external_template_name text,
  language text NOT NULL DEFAULT 'en',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE marketing_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'approved', 'scheduled', 'running', 'completed', 'cancelled'
  )),
  segment_key text CHECK (segment_key IS NULL OR segment_key IN (
    'new', 'regular', 'loyal', 'vip', 'at_risk', 'inactive', 'lost'
  )),
  template_id uuid REFERENCES message_templates (id),
  body text NOT NULL CHECK (char_length(body) BETWEEN 2 AND 1000),
  external_template_name text,
  public_title text,
  show_on_card boolean NOT NULL DEFAULT false,
  scheduled_at timestamptz,
  approved_at timestamptz,
  approved_by uuid REFERENCES users (id),
  created_by uuid NOT NULL REFERENCES users (id),
  launched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX marketing_campaigns_business_idx ON marketing_campaigns (business_id, created_at DESC);

CREATE TABLE campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  campaign_id uuid NOT NULL REFERENCES marketing_campaigns (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  status text NOT NULL CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  skip_reason text,
  message_log_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, customer_id)
);

CREATE TABLE automation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  trigger_type text NOT NULL CHECK (trigger_type IN (
    'new_registration', 'inactive_14', 'inactive_30', 'birthday', 'reward_unlocked', 'vip'
  )),
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 2 AND 1000),
  external_template_name text,
  enabled boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX automation_rules_business_idx ON automation_rules (business_id) WHERE enabled;

CREATE TABLE automation_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  rule_id uuid NOT NULL REFERENCES automation_rules (id),
  customer_id uuid NOT NULL REFERENCES customers (id),
  dedupe_key text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  executed_at timestamptz
);

CREATE TABLE message_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  customer_id uuid REFERENCES customers (id),
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  direction text NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  purpose text NOT NULL CHECK (purpose IN ('marketing', 'transactional')),
  template_id uuid REFERENCES message_templates (id),
  campaign_id uuid REFERENCES marketing_campaigns (id),
  automation_execution_id uuid REFERENCES automation_executions (id),
  to_address text,
  body_rendered text NOT NULL,
  external_template_name text,
  provider text,
  provider_message_id text,
  status text NOT NULL CHECK (status IN ('queued', 'sending', 'sent', 'delivered', 'failed', 'skipped', 'received')),
  error text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX message_logs_queue_idx ON message_logs (status, next_attempt_at, created_at);
CREATE INDEX message_logs_business_idx ON message_logs (business_id, created_at DESC);
CREATE UNIQUE INDEX message_logs_provider_uidx
  ON message_logs (provider, provider_message_id)
  WHERE provider_message_id IS NOT NULL;

ALTER TABLE campaign_recipients
  ADD CONSTRAINT campaign_recipients_message_fk
  FOREIGN KEY (message_log_id) REFERENCES message_logs (id);

CREATE TABLE wallet_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  card_id uuid NOT NULL REFERENCES loyalty_cards (id),
  provider text NOT NULL CHECK (provider IN ('apple', 'google')),
  external_id text,
  status text NOT NULL CHECK (status IN ('pending', 'issued', 'unavailable', 'error')),
  last_error text,
  last_pushed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (card_id, provider)
);

CREATE TABLE business_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  provider text NOT NULL CHECK (provider IN ('whatsapp', 'email', 'apple_wallet', 'google_wallet', 'payments', 'storage')),
  status text NOT NULL CHECK (status IN ('disconnected', 'connected', 'error')),
  public_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  secret_ciphertext text,
  last_error text,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, provider)
);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid,
  actor_type text NOT NULL,
  actor_id uuid,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_logs_metadata_chk CHECK (octet_length(metadata::text) < 8000)
);

CREATE INDEX audit_logs_business_idx ON audit_logs (business_id, created_at DESC);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  user_id uuid REFERENCES users (id),
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 2 AND 500),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notifications_user_idx ON notifications (business_id, user_id, created_at DESC);

CREATE TABLE phone_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  phone_e164 text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX phone_challenges_lookup_idx ON phone_challenges (business_id, phone_e164, created_at DESC);

CREATE TRIGGER users_updated BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER platform_admins_updated BEFORE UPDATE ON platform_admins
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER businesses_updated BEFORE UPDATE ON businesses
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER business_locations_updated BEFORE UPDATE ON business_locations
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER business_users_updated BEFORE UPDATE ON business_users
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER subscriptions_updated BEFORE UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER customers_updated BEFORE UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER memberships_updated BEFORE UPDATE ON customer_business_memberships
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER programs_updated BEFORE UPDATE ON loyalty_programs
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER cards_updated BEFORE UPDATE ON loyalty_cards
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER balances_updated BEFORE UPDATE ON loyalty_balances
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER products_updated BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER rewards_updated BEFORE UPDATE ON rewards
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER templates_updated BEFORE UPDATE ON message_templates
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER campaigns_updated BEFORE UPDATE ON marketing_campaigns
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER automation_rules_updated BEFORE UPDATE ON automation_rules
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER message_logs_updated BEFORE UPDATE ON message_logs
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER wallet_passes_updated BEFORE UPDATE ON wallet_passes
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
CREATE TRIGGER integrations_updated BEFORE UPDATE ON business_integrations
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
