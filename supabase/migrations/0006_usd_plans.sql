-- Prices are integer cents in USD. Starter and Business limits and features are not changed.
-- Pro is the trial entitlement. Premium and Enterprise stay available to existing rows.

ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_key_check;
ALTER TABLE subscription_plans ADD CONSTRAINT subscription_plans_key_check
  CHECK (key IN ('starter', 'pro', 'business', 'premium', 'enterprise'));

ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS yearly_price_cents integer;
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS extra_branch_cents integer;
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD';

ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_yearly_price_cents_check;
ALTER TABLE subscription_plans ADD CONSTRAINT subscription_plans_yearly_price_cents_check
  CHECK (yearly_price_cents IS NULL OR yearly_price_cents >= 0);

ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_extra_branch_cents_check;
ALTER TABLE subscription_plans ADD CONSTRAINT subscription_plans_extra_branch_cents_check
  CHECK (extra_branch_cents IS NULL OR extra_branch_cents >= 0);

ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_currency_check;
ALTER TABLE subscription_plans ADD CONSTRAINT subscription_plans_currency_check
  CHECK (currency IN ('USD', 'SAR'));

UPDATE subscription_plans
SET price_cents = 1300, yearly_price_cents = 13000, extra_branch_cents = NULL, currency = 'USD'
WHERE key = 'starter';

UPDATE subscription_plans
SET price_cents = 6600, yearly_price_cents = 66000, extra_branch_cents = 500, currency = 'USD'
WHERE key = 'business';

INSERT INTO subscription_plans (key, name, price_cents, yearly_price_cents, extra_branch_cents, currency, billing_interval, limits, features)
VALUES (
  'pro',
  'Pro',
  2400,
  24000,
  800,
  'USD',
  'month',
  '{"maxCustomers":1000,"maxEmployees":5,"maxLocations":2,"maxAutomations":5}'::jsonb,
  '{"campaigns":true,"ai":false,"advancedAnalytics":false,"apiAccess":false}'::jsonb
)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  price_cents = EXCLUDED.price_cents,
  yearly_price_cents = EXCLUDED.yearly_price_cents,
  extra_branch_cents = EXCLUDED.extra_branch_cents,
  currency = EXCLUDED.currency;

CREATE OR REPLACE FUNCTION app_private.register_business(
  p_name text,
  p_slug text,
  p_category text,
  p_country text,
  p_timezone text,
  p_currency text,
  p_email text,
  p_password_hash text,
  p_first_name text,
  p_last_name text,
  p_status text
) RETURNS TABLE (business_id uuid, user_id uuid, business_user_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
DECLARE
  v_user_id uuid;
  v_business_id uuid;
  v_member_id uuid;
  v_role_id uuid;
  v_plan_id uuid;
BEGIN
  IF p_status NOT IN ('pending', 'active') THEN
    RAISE EXCEPTION 'invalid_status';
  END IF;
  SELECT id INTO v_role_id FROM public.roles WHERE key = 'owner';
  SELECT id INTO v_plan_id FROM public.subscription_plans WHERE key = 'pro';
  IF v_role_id IS NULL OR v_plan_id IS NULL THEN
    RAISE EXCEPTION 'seed_missing';
  END IF;

  INSERT INTO public.users (email, password_hash, first_name, last_name)
  VALUES (lower(btrim(p_email)), p_password_hash, btrim(p_first_name), btrim(p_last_name))
  RETURNING id INTO v_user_id;

  INSERT INTO public.businesses (name, slug, category, country, timezone, currency, email, status)
  VALUES (btrim(p_name), p_slug, p_category, p_country, p_timezone, p_currency, lower(btrim(p_email)), p_status)
  RETURNING id INTO v_business_id;

  INSERT INTO public.business_users (business_id, user_id, role_id)
  VALUES (v_business_id, v_user_id, v_role_id)
  RETURNING id INTO v_member_id;

  INSERT INTO public.subscriptions (business_id, plan_id, status, provider, trial_ends_at, current_period_end)
  VALUES (v_business_id, v_plan_id, 'trialing', 'manual', now() + interval '30 days', now() + interval '30 days');

  PERFORM app_private.record_audit(v_business_id, 'user', v_user_id, 'business.registered', 'business', v_business_id, jsonb_build_object('status', p_status, 'plan', 'pro', 'trial_days', 30), NULL);

  RETURN QUERY SELECT v_business_id, v_user_id, v_member_id;
END;
$$;
