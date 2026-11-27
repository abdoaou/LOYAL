-- Roles, row level security, and privileged functions.
-- Request handlers connect as loyalty_app. The worker connects as loyalty_worker.
-- Neither role is a superuser. Password hashes and integration secrets are not selectable.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'loyalty_tenant') THEN
    CREATE ROLE loyalty_tenant NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'loyalty_app') THEN
    CREATE ROLE loyalty_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'loyalty_worker') THEN
    CREATE ROLE loyalty_worker LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

-- A superuser connection strips SUPERUSER and BYPASSRLS if an older role had them.
-- Supabase SQL editor's postgres role is not a superuser, so it cannot touch those
-- attributes. The CREATE above already makes new roles non-superuser.
DO $$
BEGIN
  IF (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    ALTER ROLE loyalty_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    ALTER ROLE loyalty_worker NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  ELSE
    ALTER ROLE loyalty_app NOCREATEDB NOCREATEROLE;
    ALTER ROLE loyalty_worker NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;
GRANT loyalty_tenant TO loyalty_app;
GRANT loyalty_tenant TO loyalty_worker;
GRANT USAGE ON SCHEMA public TO loyalty_tenant;
GRANT USAGE ON SCHEMA app_private TO loyalty_app;
GRANT USAGE ON SCHEMA app_private TO loyalty_worker;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;

CREATE OR REPLACE FUNCTION app_private.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = app_private, public
AS $$
  SELECT current_setting('app.platform_admin', true) = 'true'
$$;

CREATE OR REPLACE FUNCTION app_private.business_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = app_private, public
AS $$
  SELECT NULLIF(current_setting('app.business_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_private.user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = app_private, public
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_private.customer_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = app_private, public
AS $$
  SELECT NULLIF(current_setting('app.customer_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_private.actor_role()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = app_private, public
AS $$
  SELECT NULLIF(current_setting('app.actor_role', true), '')
$$;

CREATE OR REPLACE FUNCTION app_private.in_business(target uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = app_private, public
AS $$
  SELECT app_private.is_platform_admin() OR target = app_private.business_id()
$$;

CREATE OR REPLACE FUNCTION app_private.is_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = app_private, public
AS $$
  SELECT app_private.is_platform_admin() OR app_private.actor_role() = 'owner'
$$;

CREATE OR REPLACE FUNCTION app_private.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = app_private, public
AS $$
  SELECT app_private.actor_role() IN ('owner', 'employee') OR app_private.is_platform_admin()
$$;

CREATE OR REPLACE FUNCTION app_private.reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = app_private, public
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER loyalty_ledger_append_only
  BEFORE UPDATE OR DELETE ON loyalty_ledger
  FOR EACH ROW EXECUTE FUNCTION app_private.reject_mutation();

CREATE TRIGGER consent_records_append_only
  BEFORE UPDATE OR DELETE ON consent_records
  FOR EACH ROW EXECUTE FUNCTION app_private.reject_mutation();

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION app_private.reject_mutation();

CREATE OR REPLACE FUNCTION app_private.transactions_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = app_private, public
AS $$
BEGIN
  IF NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
     OR NEW.card_id IS DISTINCT FROM OLD.card_id
     OR NEW.program_id IS DISTINCT FROM OLD.program_id
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.reversal_of_id IS DISTINCT FROM OLD.reversal_of_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'transactions are immutable except status';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transactions_immutable
  BEFORE UPDATE ON transactions
  FOR EACH ROW EXECUTE FUNCTION app_private.transactions_guard();

CREATE OR REPLACE FUNCTION app_private.redemptions_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = app_private, public
AS $$
BEGIN
  IF NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.reward_id IS DISTINCT FROM OLD.reward_id
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.card_id IS DISTINCT FROM OLD.card_id
     OR NEW.points_spent IS DISTINCT FROM OLD.points_spent
     OR NEW.stamps_spent IS DISTINCT FROM OLD.stamps_spent
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
  THEN
    RAISE EXCEPTION 'reward redemptions are immutable except status';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER redemptions_immutable
  BEFORE UPDATE ON reward_redemptions
  FOR EACH ROW EXECUTE FUNCTION app_private.redemptions_guard();

-- Privileged functions. SECURITY DEFINER bypasses RLS, so each function stays narrow.

CREATE OR REPLACE FUNCTION app_private.record_audit(
  p_business_id uuid,
  p_actor_type text,
  p_actor_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb,
  p_ip text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
BEGIN
  INSERT INTO public.audit_logs (business_id, actor_type, actor_id, action, entity_type, entity_id, metadata, ip)
  VALUES (
    p_business_id,
    p_actor_type,
    p_actor_id,
    p_action,
    p_entity_type,
    p_entity_id,
    COALESCE(p_metadata, '{}'::jsonb),
    p_ip
  );
END;
$$;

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
  SELECT id INTO v_plan_id FROM public.subscription_plans WHERE key = 'starter';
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

  INSERT INTO public.subscriptions (business_id, plan_id, status, provider, current_period_end)
  VALUES (v_business_id, v_plan_id, 'active', 'manual', now() + interval '30 days');

  PERFORM app_private.record_audit(v_business_id, 'user', v_user_id, 'business.registered', 'business', v_business_id, jsonb_build_object('status', p_status), NULL);

  RETURN QUERY SELECT v_business_id, v_user_id, v_member_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.auth_business_users(p_email text)
RETURNS TABLE (
  user_id uuid,
  password_hash text,
  business_user_id uuid,
  business_id uuid,
  role_key text,
  member_status text,
  business_status text,
  business_name text,
  first_name text,
  last_name text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  SELECT u.id, u.password_hash, bu.id, b.id, r.key, bu.status, b.status, b.name, u.first_name, u.last_name
  FROM public.users u
  JOIN public.business_users bu ON bu.user_id = u.id AND bu.deleted_at IS NULL
  JOIN public.businesses b ON b.id = bu.business_id AND b.deleted_at IS NULL
  JOIN public.roles r ON r.id = bu.role_id
  WHERE lower(u.email) = lower(p_email);
$$;

CREATE OR REPLACE FUNCTION app_private.auth_business_users_by_id(p_user_id uuid)
RETURNS TABLE (
  user_id uuid,
  password_hash text,
  business_user_id uuid,
  business_id uuid,
  role_key text,
  member_status text,
  business_status text,
  business_name text,
  first_name text,
  last_name text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  SELECT u.id, u.password_hash, bu.id, b.id, r.key, bu.status, b.status, b.name, u.first_name, u.last_name
  FROM public.users u
  JOIN public.business_users bu ON bu.user_id = u.id AND bu.deleted_at IS NULL
  JOIN public.businesses b ON b.id = bu.business_id AND b.deleted_at IS NULL
  JOIN public.roles r ON r.id = bu.role_id
  WHERE u.id = p_user_id;
$$;

CREATE OR REPLACE FUNCTION app_private.auth_platform_admin(p_email text)
RETURNS TABLE (
  admin_id uuid,
  password_hash text,
  name text,
  email text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  SELECT id, password_hash, name, email
  FROM public.platform_admins
  WHERE lower(email) = lower(p_email);
$$;

CREATE OR REPLACE FUNCTION app_private.public_business(p_slug text)
RETURNS TABLE (
  id uuid,
  name text,
  slug text,
  category text,
  country text,
  currency text,
  accent_color text,
  logo_url text,
  status text,
  phone_verification_required boolean,
  program_type text,
  stamps_required integer,
  reward_name text,
  points_per_currency_unit numeric
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  SELECT b.id, b.name, b.slug, b.category, b.country, b.currency, b.accent_color, b.logo_url,
         b.status, b.phone_verification_required, p.type, p.stamps_required, p.reward_name, p.points_per_currency_unit
  FROM public.businesses b
  LEFT JOIN public.loyalty_programs p ON p.business_id = b.id AND p.status = 'active'
  WHERE b.slug = p_slug AND b.deleted_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION app_private.lookup_card(p_token text)
RETURNS TABLE (
  business_id uuid,
  customer_id uuid,
  card_id uuid,
  membership_id uuid
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  SELECT c.business_id, c.customer_id, c.id, c.membership_id
  FROM public.loyalty_cards c
  JOIN public.businesses b ON b.id = c.business_id
  JOIN public.customer_business_memberships m ON m.id = c.membership_id
  WHERE c.public_token = p_token
    AND c.status = 'active'
    AND b.status = 'active'
    AND b.deleted_at IS NULL
    AND m.deleted_at IS NULL
    AND m.status = 'active';
$$;

CREATE OR REPLACE FUNCTION app_private.customer_id_by_phone(p_phone text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  SELECT id FROM public.customers WHERE phone_e164 = p_phone;
$$;

CREATE OR REPLACE FUNCTION app_private.register_customer(
  p_slug text,
  p_first_name text,
  p_last_name text,
  p_phone text,
  p_email text,
  p_birthday date,
  p_marketing boolean,
  p_code_hash text,
  p_ip text,
  p_user_agent text
) RETURNS TABLE (
  out_business_id uuid,
  out_customer_id uuid,
  out_membership_id uuid,
  out_card_token text,
  out_already_registered boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
DECLARE
  v_business public.businesses%ROWTYPE;
  v_customer_id uuid;
  v_membership_id uuid;
  v_token text;
  v_program_id uuid;
BEGIN
  SELECT * INTO v_business FROM public.businesses WHERE slug = p_slug AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'business_not_found';
  END IF;
  IF v_business.status <> 'active' THEN
    RAISE EXCEPTION 'business_unavailable';
  END IF;
  IF v_business.phone_verification_required THEN
    IF p_code_hash IS NULL OR NOT app_private.consume_phone_challenge(v_business.id, p_phone, p_code_hash) THEN
      RAISE EXCEPTION 'invalid_verification_code';
    END IF;
  END IF;
  SELECT id INTO v_program_id FROM public.loyalty_programs
  WHERE business_id = v_business.id AND status = 'active';
  IF v_program_id IS NULL THEN
    RAISE EXCEPTION 'program_not_ready';
  END IF;

  SELECT id INTO v_customer_id FROM public.customers WHERE phone_e164 = p_phone;
  IF v_customer_id IS NULL THEN
    INSERT INTO public.customers (phone_e164, email, first_name, last_name, birthday)
    VALUES (p_phone, NULLIF(lower(btrim(COALESCE(p_email, ''))), ''), btrim(p_first_name), btrim(p_last_name), p_birthday)
    RETURNING id INTO v_customer_id;
  END IF;

  SELECT m.id, c.public_token INTO v_membership_id, v_token
  FROM public.customer_business_memberships m
  JOIN public.loyalty_cards c ON c.membership_id = m.id
  WHERE m.business_id = v_business.id AND m.customer_id = v_customer_id AND m.deleted_at IS NULL;

  IF v_membership_id IS NOT NULL THEN
    RETURN QUERY SELECT v_business.id, v_customer_id, v_membership_id, v_token, true;
    RETURN;
  END IF;

  INSERT INTO public.customer_business_memberships (
    business_id, customer_id, first_name, last_name, email, birthday,
    marketing_opt_in, terms_accepted_at, privacy_accepted_at
  ) VALUES (
    v_business.id, v_customer_id, btrim(p_first_name), btrim(p_last_name),
    NULLIF(lower(btrim(COALESCE(p_email, ''))), ''), p_birthday,
    p_marketing, now(), now()
  ) RETURNING id INTO v_membership_id;

  v_token := translate(encode(gen_random_bytes(32), 'base64'), '+/=', '-_');

  INSERT INTO public.loyalty_cards (business_id, customer_id, membership_id, program_id, public_token)
  VALUES (v_business.id, v_customer_id, v_membership_id, v_program_id, v_token);

  INSERT INTO public.loyalty_balances (business_id, card_id)
  SELECT v_business.id, id FROM public.loyalty_cards WHERE public_token = v_token;

  INSERT INTO public.consent_records (business_id, customer_id, channel, granted, source, ip, user_agent)
  VALUES
    (v_business.id, v_customer_id, 'marketing', p_marketing, 'registration', p_ip, left(COALESCE(p_user_agent, ''), 300)),
    (v_business.id, v_customer_id, 'email', p_marketing, 'registration', p_ip, left(COALESCE(p_user_agent, ''), 300)),
    (v_business.id, v_customer_id, 'whatsapp', p_marketing, 'registration', p_ip, left(COALESCE(p_user_agent, ''), 300));

  PERFORM app_private.record_audit(
    v_business.id, 'customer', v_customer_id, 'customer.registered', 'customer', v_customer_id,
    jsonb_build_object('marketingOptIn', p_marketing), p_ip
  );

  RETURN QUERY SELECT v_business.id, v_customer_id, v_membership_id, v_token, false;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.create_phone_challenge(
  p_business_id uuid,
  p_phone text,
  p_code_hash text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
BEGIN
  IF (
    SELECT count(*) FROM public.phone_challenges
    WHERE business_id = p_business_id AND phone_e164 = p_phone AND created_at > now() - interval '1 hour'
  ) >= 5 THEN
    RAISE EXCEPTION 'too_many_challenges';
  END IF;
  INSERT INTO public.phone_challenges (business_id, phone_e164, code_hash, expires_at)
  VALUES (p_business_id, p_phone, p_code_hash, now() + interval '10 minutes');
END;
$$;

CREATE OR REPLACE FUNCTION app_private.consume_phone_challenge(
  p_business_id uuid,
  p_phone text,
  p_code_hash text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
DECLARE
  v_id uuid;
  v_hash text;
  v_attempts integer;
BEGIN
  SELECT id, code_hash, attempts INTO v_id, v_hash, v_attempts
  FROM public.phone_challenges
  WHERE business_id = p_business_id AND phone_e164 = p_phone AND consumed_at IS NULL AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF v_id IS NULL OR v_attempts >= 5 THEN
    RETURN false;
  END IF;
  IF v_hash = p_code_hash THEN
    UPDATE public.phone_challenges SET consumed_at = now() WHERE id = v_id;
    RETURN true;
  END IF;
  UPDATE public.phone_challenges SET attempts = attempts + 1 WHERE id = v_id;
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.create_session(
  p_subject_type text,
  p_subject_id uuid,
  p_business_id uuid,
  p_business_user_id uuid,
  p_customer_id uuid,
  p_role_key text,
  p_token_hash text,
  p_expires_at timestamptz,
  p_user_agent text,
  p_ip text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.sessions (
    subject_type, subject_id, business_id, business_user_id, customer_id,
    role_key, token_hash, expires_at, user_agent, ip
  ) VALUES (
    p_subject_type, p_subject_id, p_business_id, p_business_user_id, p_customer_id,
    p_role_key, p_token_hash, p_expires_at, left(COALESCE(p_user_agent, ''), 300), p_ip
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.find_session(p_token_hash text)
RETURNS TABLE (
  session_id uuid,
  subject_type text,
  subject_id uuid,
  business_id uuid,
  business_user_id uuid,
  customer_id uuid,
  role_key text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  SELECT id, subject_type, subject_id, business_id, business_user_id, customer_id, role_key
  FROM public.sessions
  WHERE token_hash = p_token_hash AND revoked_at IS NULL AND expires_at > now();
$$;

CREATE OR REPLACE FUNCTION app_private.revoke_session(p_token_hash text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  UPDATE public.sessions SET revoked_at = now()
  WHERE token_hash = p_token_hash AND revoked_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION app_private.create_employee(
  p_actor_user_id uuid,
  p_business_id uuid,
  p_email text,
  p_password_hash text,
  p_first_name text,
  p_last_name text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
DECLARE
  v_user_id uuid;
  v_member_id uuid;
  v_role_id uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.business_users bu
    JOIN public.roles r ON r.id = bu.role_id
    WHERE bu.user_id = p_actor_user_id
      AND bu.business_id = p_business_id
      AND r.key = 'owner'
      AND bu.status = 'active'
      AND bu.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  SELECT id INTO v_role_id FROM public.roles WHERE key = 'employee';
  INSERT INTO public.users (email, password_hash, first_name, last_name)
  VALUES (lower(btrim(p_email)), p_password_hash, btrim(p_first_name), btrim(p_last_name))
  RETURNING id INTO v_user_id;
  INSERT INTO public.business_users (business_id, user_id, role_id)
  VALUES (p_business_id, v_user_id, v_role_id)
  RETURNING id INTO v_member_id;
  PERFORM app_private.record_audit(p_business_id, 'user', p_actor_user_id, 'employee.created', 'business_user', v_member_id, jsonb_build_object('email', lower(btrim(p_email))), NULL);
  RETURN v_member_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.set_business_status(
  p_admin_id uuid,
  p_business_id uuid,
  p_status text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
BEGIN
  IF p_status NOT IN ('pending', 'active', 'suspended') THEN
    RAISE EXCEPTION 'invalid_status';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.platform_admins WHERE id = p_admin_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  UPDATE public.businesses SET status = p_status WHERE id = p_business_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'business_not_found';
  END IF;
  PERFORM app_private.record_audit(p_business_id, 'platform_admin', p_admin_id, 'business.status_changed', 'business', p_business_id, jsonb_build_object('status', p_status), NULL);
END;
$$;

CREATE OR REPLACE FUNCTION app_private.set_subscription_plan(
  p_admin_id uuid,
  p_business_id uuid,
  p_plan_key text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
DECLARE
  v_plan_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.platform_admins WHERE id = p_admin_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  SELECT id INTO v_plan_id FROM public.subscription_plans WHERE key = p_plan_key;
  IF v_plan_id IS NULL THEN
    RAISE EXCEPTION 'plan_not_found';
  END IF;
  UPDATE public.subscriptions SET plan_id = v_plan_id, status = 'active', provider = 'manual'
  WHERE business_id = p_business_id;
  PERFORM app_private.record_audit(p_business_id, 'platform_admin', p_admin_id, 'subscription.plan_changed', 'subscription', p_business_id, jsonb_build_object('plan', p_plan_key), NULL);
END;
$$;

CREATE OR REPLACE FUNCTION app_private.anonymize_membership(
  p_business_id uuid,
  p_customer_id uuid,
  p_actor_role text,
  p_actor_id uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
DECLARE
  v_allowed boolean := false;
BEGIN
  IF p_actor_role = 'customer' AND p_actor_id = p_customer_id THEN
    v_allowed := true;
  ELSIF p_actor_role = 'owner' AND EXISTS (
    SELECT 1 FROM public.business_users bu
    JOIN public.roles r ON r.id = bu.role_id
    WHERE bu.user_id = p_actor_id AND bu.business_id = p_business_id AND r.key = 'owner'
      AND bu.status = 'active' AND bu.deleted_at IS NULL
  ) THEN
    v_allowed := true;
  END IF;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE public.customer_business_memberships
  SET first_name = 'Deleted', last_name = 'Customer', email = NULL, birthday = NULL,
      marketing_opt_in = false, location_opt_in = false, status = 'blocked', deleted_at = now()
  WHERE business_id = p_business_id AND customer_id = p_customer_id AND deleted_at IS NULL;

  UPDATE public.loyalty_cards
  SET status = 'revoked', public_token = translate(encode(gen_random_bytes(32), 'base64'), '+/=', '-_')
  WHERE business_id = p_business_id AND customer_id = p_customer_id AND status = 'active';

  INSERT INTO public.consent_records (business_id, customer_id, channel, granted, source)
  VALUES
    (p_business_id, p_customer_id, 'marketing', false, 'deletion'),
    (p_business_id, p_customer_id, 'email', false, 'deletion'),
    (p_business_id, p_customer_id, 'whatsapp', false, 'deletion'),
    (p_business_id, p_customer_id, 'location', false, 'deletion');

  IF NOT EXISTS (
    SELECT 1 FROM public.customer_business_memberships
    WHERE customer_id = p_customer_id AND deleted_at IS NULL
  ) THEN
    UPDATE public.customers
    SET first_name = 'Deleted', last_name = 'Customer', email = NULL, birthday = NULL,
        phone_e164 = '+1999' || lpad((floor(random() * 10000000)::int)::text, 7, '0'),
        anonymized_at = now()
    WHERE id = p_customer_id;
  END IF;

  PERFORM app_private.record_audit(p_business_id, p_actor_role, p_actor_id, 'customer.anonymized', 'customer', p_customer_id, '{}'::jsonb, NULL);
END;
$$;

CREATE OR REPLACE FUNCTION app_private.list_active_business_ids()
RETURNS TABLE (id uuid)
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  SELECT b.id FROM public.businesses b WHERE b.status = 'active' AND b.deleted_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION app_private.claim_outbound_messages(p_limit integer)
RETURNS TABLE (
  id uuid,
  business_id uuid,
  customer_id uuid,
  channel text,
  to_address text,
  body_rendered text,
  purpose text,
  attempts integer,
  external_template_name text,
  secret_ciphertext text,
  public_config jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
#variable_conflict use_column
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50 THEN
    p_limit := 20;
  END IF;
  RETURN QUERY
  WITH picked AS (
    SELECT m.id
    FROM public.message_logs m
    WHERE m.status = 'queued'
      AND m.direction = 'outbound'
      AND (m.next_attempt_at IS NULL OR m.next_attempt_at <= now())
    ORDER BY m.created_at
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  ),
  updated AS (
    UPDATE public.message_logs m
    SET status = 'sending', attempts = m.attempts + 1, updated_at = now()
    FROM picked
    WHERE m.id = picked.id
    RETURNING m.id, m.business_id, m.customer_id, m.channel, m.to_address, m.body_rendered, m.purpose, m.attempts, m.external_template_name
  )
  SELECT u.id, u.business_id, u.customer_id, u.channel, u.to_address, u.body_rendered, u.purpose, u.attempts,
         u.external_template_name, i.secret_ciphertext, COALESCE(i.public_config, '{}'::jsonb)
  FROM updated u
  LEFT JOIN public.business_integrations i
    ON i.business_id = u.business_id AND i.provider = u.channel AND i.status = 'connected';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.complete_outbound_message(
  p_id uuid,
  p_status text,
  p_provider text,
  p_provider_message_id text,
  p_error text,
  p_retry boolean
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
BEGIN
  IF p_status NOT IN ('sent', 'failed', 'skipped', 'queued') THEN
    RAISE EXCEPTION 'invalid_status';
  END IF;
  UPDATE public.message_logs
  SET status = CASE WHEN p_retry AND attempts < 3 THEN 'queued' ELSE p_status END,
      provider = COALESCE(p_provider, provider),
      provider_message_id = COALESCE(p_provider_message_id, provider_message_id),
      error = p_error,
      next_attempt_at = CASE WHEN p_retry AND attempts < 3 THEN now() + interval '2 minutes' ELSE next_attempt_at END,
      updated_at = now()
  WHERE id = p_id AND status = 'sending';

  UPDATE public.automation_executions e
  SET status = CASE WHEN p_retry AND m.attempts < 3 THEN 'queued' ELSE p_status END,
      error = p_error,
      executed_at = CASE WHEN p_retry AND m.attempts < 3 THEN NULL ELSE now() END
  FROM public.message_logs m
  WHERE m.id = p_id AND e.id = m.automation_execution_id;

  UPDATE public.campaign_recipients r
  SET status = CASE
    WHEN p_status = 'sent' THEN 'sent'
    WHEN p_retry THEN 'pending'
    WHEN p_status = 'skipped' THEN 'skipped'
    ELSE 'failed'
  END
  FROM public.message_logs m
  WHERE m.id = p_id AND r.message_log_id = m.id;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.requeue_stuck_messages()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.message_logs
  SET status = 'queued', error = 'requeued after sending stalled', updated_at = now()
  WHERE status = 'sending' AND updated_at < now() - interval '10 minutes';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.business_for_whatsapp(p_phone_number_id text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
  SELECT business_id FROM public.business_integrations
  WHERE provider = 'whatsapp'
    AND status = 'connected'
    AND public_config->>'phoneNumberId' = p_phone_number_id
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.create_platform_admin(
  p_email text,
  p_password_hash text,
  p_name text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.platform_admins (email, password_hash, name)
  VALUES (lower(btrim(p_email)), p_password_hash, btrim(p_name))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Table privileges for the tenant roles. Deletes are not granted.
GRANT SELECT, UPDATE ON businesses TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON business_locations TO loyalty_tenant;
GRANT SELECT, UPDATE ON business_users TO loyalty_tenant;
GRANT SELECT, UPDATE ON users TO loyalty_tenant;
GRANT SELECT ON roles TO loyalty_tenant;
GRANT SELECT ON subscription_plans TO loyalty_tenant;
GRANT SELECT, UPDATE ON subscriptions TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON customers TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON customer_business_memberships TO loyalty_tenant;
GRANT SELECT, INSERT ON consent_records TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON loyalty_programs TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON loyalty_cards TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON loyalty_balances TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON products TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON rewards TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON transactions TO loyalty_tenant;
GRANT SELECT, INSERT ON transaction_items TO loyalty_tenant;
GRANT SELECT, INSERT ON loyalty_ledger TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON reward_redemptions TO loyalty_tenant;
GRANT SELECT, INSERT ON customer_visits TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON customer_segments TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON customer_predictions TO loyalty_tenant;
GRANT SELECT, INSERT ON model_runs TO loyalty_tenant;
GRANT SELECT, INSERT ON customer_notes TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON message_templates TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON marketing_campaigns TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON campaign_recipients TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON automation_rules TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON automation_executions TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON message_logs TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON wallet_passes TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON business_integrations TO loyalty_tenant;
GRANT SELECT, INSERT, UPDATE ON notifications TO loyalty_tenant;
GRANT SELECT ON audit_logs TO loyalty_tenant;

REVOKE SELECT (password_hash) ON users FROM loyalty_tenant;
REVOKE SELECT (secret_ciphertext) ON business_integrations FROM loyalty_tenant;
REVOKE ALL ON platform_admins FROM loyalty_tenant;
REVOKE ALL ON sessions FROM loyalty_tenant;
REVOKE ALL ON phone_challenges FROM loyalty_tenant;
-- The Node migrate script creates this before applying files. The SQL editor does not.
CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON schema_migrations FROM loyalty_tenant;

-- Row level security. Missing policies deny access.
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
ALTER TABLE business_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_locations FORCE ROW LEVEL SECURITY;
ALTER TABLE business_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_users FORCE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_business_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_business_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_records FORCE ROW LEVEL SECURITY;
ALTER TABLE loyalty_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_programs FORCE ROW LEVEL SECURITY;
ALTER TABLE loyalty_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_cards FORCE ROW LEVEL SECURITY;
ALTER TABLE loyalty_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_balances FORCE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
ALTER TABLE rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE rewards FORCE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions FORCE ROW LEVEL SECURITY;
ALTER TABLE transaction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_items FORCE ROW LEVEL SECURITY;
ALTER TABLE loyalty_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_ledger FORCE ROW LEVEL SECURITY;
ALTER TABLE reward_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE reward_redemptions FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_visits FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_segments FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_predictions FORCE ROW LEVEL SECURITY;
ALTER TABLE model_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_notes FORCE ROW LEVEL SECURITY;
ALTER TABLE message_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_templates FORCE ROW LEVEL SECURITY;
ALTER TABLE marketing_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_campaigns FORCE ROW LEVEL SECURITY;
ALTER TABLE campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_recipients FORCE ROW LEVEL SECURITY;
ALTER TABLE automation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_rules FORCE ROW LEVEL SECURITY;
ALTER TABLE automation_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_executions FORCE ROW LEVEL SECURITY;
ALTER TABLE message_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE wallet_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet_passes FORCE ROW LEVEL SECURITY;
ALTER TABLE business_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_integrations FORCE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admins FORCE ROW LEVEL SECURITY;
ALTER TABLE phone_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE phone_challenges FORCE ROW LEVEL SECURITY;
ALTER TABLE subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE schema_migrations FORCE ROW LEVEL SECURITY;

CREATE POLICY plans_read ON subscription_plans FOR SELECT USING (true);
CREATE POLICY roles_read ON roles FOR SELECT USING (true);

CREATE POLICY businesses_select ON businesses FOR SELECT
  USING (app_private.in_business(id));
CREATE POLICY businesses_update ON businesses FOR UPDATE
  USING (app_private.in_business(id) AND app_private.is_owner())
  WITH CHECK (app_private.in_business(id) AND app_private.is_owner());

CREATE POLICY locations_all ON business_locations FOR ALL
  USING (app_private.in_business(business_id) AND (app_private.is_owner() OR app_private.actor_role() = 'system'))
  WITH CHECK (app_private.in_business(business_id) AND (app_private.is_owner() OR app_private.actor_role() = 'system'));

CREATE POLICY business_users_select ON business_users FOR SELECT
  USING (
    app_private.is_platform_admin()
    OR (business_id = app_private.business_id() AND app_private.actor_role() IN ('owner', 'system'))
    OR (business_id = app_private.business_id() AND user_id = app_private.user_id())
  );
CREATE POLICY business_users_update ON business_users FOR UPDATE
  USING (business_id = app_private.business_id() AND app_private.actor_role() = 'owner')
  WITH CHECK (business_id = app_private.business_id() AND app_private.actor_role() = 'owner');

CREATE POLICY users_select ON users FOR SELECT
  USING (
    id = app_private.user_id()
    OR app_private.is_platform_admin()
    OR (
      app_private.actor_role() = 'owner'
      AND EXISTS (
        SELECT 1 FROM public.business_users bu
        WHERE bu.user_id = users.id AND bu.business_id = app_private.business_id() AND bu.deleted_at IS NULL
      )
    )
  );
CREATE POLICY users_update ON users FOR UPDATE
  USING (
    id = app_private.user_id()
    OR (
      app_private.actor_role() = 'owner'
      AND EXISTS (
        SELECT 1 FROM public.business_users bu
        JOIN public.roles r ON r.id = bu.role_id
        WHERE bu.user_id = users.id AND bu.business_id = app_private.business_id()
          AND r.key = 'employee' AND bu.deleted_at IS NULL
      )
    )
  )
  WITH CHECK (
    id = app_private.user_id()
    OR app_private.actor_role() = 'owner'
  );

CREATE POLICY subscriptions_owner ON subscriptions FOR SELECT
  USING (app_private.in_business(business_id) AND app_private.is_owner());
CREATE POLICY subscriptions_update ON subscriptions FOR UPDATE
  USING (app_private.is_platform_admin())
  WITH CHECK (app_private.is_platform_admin());

CREATE POLICY customers_select ON customers FOR SELECT
  USING (
    app_private.is_platform_admin()
    OR id = app_private.customer_id()
    OR EXISTS (
      SELECT 1 FROM public.customer_business_memberships m
      WHERE m.customer_id = customers.id
        AND m.business_id = app_private.business_id()
        AND m.deleted_at IS NULL
        AND app_private.actor_role() IN ('owner', 'employee', 'system')
    )
  );
CREATE POLICY customers_update ON customers FOR UPDATE
  USING (id = app_private.customer_id() OR app_private.is_platform_admin())
  WITH CHECK (id = app_private.customer_id() OR app_private.is_platform_admin());

CREATE POLICY memberships_select ON customer_business_memberships FOR SELECT
  USING (
    app_private.is_platform_admin()
    OR (
      business_id = app_private.business_id()
      AND (
        app_private.actor_role() IN ('owner', 'employee', 'system')
        OR (app_private.actor_role() = 'customer' AND customer_id = app_private.customer_id())
      )
    )
  );
CREATE POLICY memberships_update ON customer_business_memberships FOR UPDATE
  USING (
    business_id = app_private.business_id()
    AND (
      app_private.actor_role() IN ('owner', 'system')
      OR (app_private.actor_role() = 'customer' AND customer_id = app_private.customer_id())
    )
  )
  WITH CHECK (business_id = app_private.business_id());

CREATE POLICY consent_select ON consent_records FOR SELECT
  USING (
    app_private.is_platform_admin()
    OR (business_id = app_private.business_id() AND app_private.actor_role() IN ('owner', 'system'))
    OR (business_id = app_private.business_id() AND customer_id = app_private.customer_id())
  );
CREATE POLICY consent_insert ON consent_records FOR INSERT
  WITH CHECK (
    business_id = app_private.business_id()
    AND (
      app_private.actor_role() IN ('owner', 'system')
      OR (app_private.actor_role() = 'customer' AND customer_id = app_private.customer_id())
    )
  );

CREATE POLICY programs_select ON loyalty_programs FOR SELECT
  USING (
    app_private.in_business(business_id)
    AND app_private.actor_role() IN ('owner', 'employee', 'customer', 'system')
  );
CREATE POLICY programs_write ON loyalty_programs FOR ALL
  USING (app_private.in_business(business_id) AND app_private.actor_role() = 'owner')
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() = 'owner');

CREATE POLICY cards_select ON loyalty_cards FOR SELECT
  USING (
    app_private.in_business(business_id)
    AND (
      app_private.actor_role() IN ('owner', 'employee', 'system')
      OR (app_private.actor_role() = 'customer' AND customer_id = app_private.customer_id())
    )
  );
CREATE POLICY cards_write ON loyalty_cards FOR UPDATE
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY balances_select ON loyalty_balances FOR SELECT
  USING (
    app_private.in_business(business_id)
    AND (
      app_private.actor_role() IN ('owner', 'employee', 'system')
      OR (
        app_private.actor_role() = 'customer'
        AND EXISTS (
          SELECT 1 FROM public.loyalty_cards c
          WHERE c.id = loyalty_balances.card_id AND c.customer_id = app_private.customer_id()
        )
      )
    )
  );
CREATE POLICY balances_write ON loyalty_balances FOR UPDATE
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'))
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'));

CREATE POLICY products_select ON products FOR SELECT
  USING (app_private.in_business(business_id) AND app_private.is_staff());
CREATE POLICY products_write ON products FOR ALL
  USING (app_private.in_business(business_id) AND app_private.actor_role() = 'owner')
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() = 'owner');

CREATE POLICY rewards_select ON rewards FOR SELECT
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'customer', 'system'));
CREATE POLICY rewards_write ON rewards FOR ALL
  USING (app_private.in_business(business_id) AND app_private.actor_role() = 'owner')
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() = 'owner');

CREATE POLICY transactions_select ON transactions FOR SELECT
  USING (
    app_private.in_business(business_id)
    AND (
      app_private.actor_role() IN ('owner', 'employee', 'system')
      OR (app_private.actor_role() = 'customer' AND customer_id = app_private.customer_id())
    )
  );
CREATE POLICY transactions_insert ON transactions FOR INSERT
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'));
CREATE POLICY transactions_update ON transactions FOR UPDATE
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'))
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'));

CREATE POLICY items_select ON transaction_items FOR SELECT
  USING (
    app_private.in_business(business_id)
    AND (
      app_private.actor_role() IN ('owner', 'employee', 'system')
      OR (
        app_private.actor_role() = 'customer'
        AND EXISTS (
          SELECT 1 FROM public.transactions t
          WHERE t.id = transaction_items.transaction_id AND t.customer_id = app_private.customer_id()
        )
      )
    )
  );
CREATE POLICY items_insert ON transaction_items FOR INSERT
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'));

CREATE POLICY ledger_select ON loyalty_ledger FOR SELECT
  USING (
    app_private.in_business(business_id)
    AND (
      app_private.actor_role() IN ('owner', 'employee', 'system')
      OR (app_private.actor_role() = 'customer' AND customer_id = app_private.customer_id())
    )
  );
CREATE POLICY ledger_insert ON loyalty_ledger FOR INSERT
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'));

CREATE POLICY redemptions_select ON reward_redemptions FOR SELECT
  USING (
    app_private.in_business(business_id)
    AND (
      app_private.actor_role() IN ('owner', 'employee', 'system')
      OR (app_private.actor_role() = 'customer' AND customer_id = app_private.customer_id())
    )
  );
CREATE POLICY redemptions_insert ON reward_redemptions FOR INSERT
  WITH CHECK (app_private.in_business(business_id) AND app_private.is_staff());
CREATE POLICY redemptions_update ON reward_redemptions FOR UPDATE
  USING (app_private.in_business(business_id) AND app_private.is_staff())
  WITH CHECK (app_private.in_business(business_id) AND app_private.is_staff());

CREATE POLICY visits_select ON customer_visits FOR SELECT
  USING (
    app_private.in_business(business_id)
    AND (
      app_private.actor_role() IN ('owner', 'employee', 'system')
      OR (app_private.actor_role() = 'customer' AND customer_id = app_private.customer_id())
    )
  );
CREATE POLICY visits_insert ON customer_visits FOR INSERT
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'));

CREATE POLICY segments_owner ON customer_segments FOR ALL
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY predictions_owner ON customer_predictions FOR ALL
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY model_runs_owner ON model_runs FOR ALL
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY notes_select ON customer_notes FOR SELECT
  USING (app_private.in_business(business_id) AND app_private.is_staff());
CREATE POLICY notes_insert ON customer_notes FOR INSERT
  WITH CHECK (app_private.in_business(business_id) AND app_private.is_staff());

CREATE POLICY templates_read ON message_templates FOR SELECT
  USING (
    (business_id IS NULL AND app_private.actor_role() IN ('owner', 'system'))
    OR (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
  );
CREATE POLICY templates_write ON message_templates FOR ALL
  USING (app_private.in_business(business_id) AND app_private.actor_role() = 'owner')
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() = 'owner');

CREATE POLICY campaigns_owner ON marketing_campaigns FOR ALL
  USING (
    app_private.is_platform_admin()
    OR (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
    OR (
      app_private.in_business(business_id)
      AND app_private.actor_role() = 'customer'
      AND show_on_card
      AND status = 'running'
    )
  )
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY recipients_owner ON campaign_recipients FOR ALL
  USING (
    app_private.in_business(business_id)
    AND (
      app_private.actor_role() IN ('owner', 'system')
      OR (app_private.actor_role() = 'customer' AND customer_id = app_private.customer_id())
    )
  )
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY rules_owner ON automation_rules FOR ALL
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY executions_read ON automation_executions FOR SELECT
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));
CREATE POLICY executions_insert ON automation_executions FOR INSERT
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'));
CREATE POLICY executions_update ON automation_executions FOR UPDATE
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY messages_select ON message_logs FOR SELECT
  USING (
    app_private.is_platform_admin()
    OR (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
    OR (app_private.in_business(business_id) AND customer_id = app_private.customer_id())
  );
CREATE POLICY messages_insert ON message_logs FOR INSERT
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'));
CREATE POLICY messages_update ON message_logs FOR UPDATE
  USING (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'))
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY wallet_owner ON wallet_passes FOR ALL
  USING (
    app_private.in_business(business_id)
    AND (
      app_private.actor_role() IN ('owner', 'system')
      OR (
        app_private.actor_role() = 'customer'
        AND EXISTS (
          SELECT 1 FROM public.loyalty_cards c
          WHERE c.id = wallet_passes.card_id AND c.customer_id = app_private.customer_id()
        )
      )
    )
  )
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'system'));

CREATE POLICY integrations_owner ON business_integrations FOR ALL
  USING (app_private.in_business(business_id) AND app_private.is_owner())
  WITH CHECK (app_private.in_business(business_id) AND app_private.is_owner());

CREATE POLICY notifications_select ON notifications FOR SELECT
  USING (
    app_private.in_business(business_id)
    AND (user_id = app_private.user_id() OR app_private.actor_role() = 'owner')
  );
CREATE POLICY notifications_insert ON notifications FOR INSERT
  WITH CHECK (app_private.in_business(business_id) AND app_private.actor_role() IN ('owner', 'employee', 'system'));
CREATE POLICY notifications_update ON notifications FOR UPDATE
  USING (app_private.in_business(business_id) AND (user_id = app_private.user_id() OR app_private.actor_role() = 'owner'))
  WITH CHECK (app_private.in_business(business_id));

CREATE POLICY audit_select ON audit_logs FOR SELECT
  USING (app_private.is_platform_admin() OR (business_id = app_private.business_id() AND app_private.actor_role() = 'owner'));

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private TO loyalty_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private TO loyalty_worker;

-- The API role must not be able to pull integration secrets through the worker claim function.
REVOKE ALL ON FUNCTION app_private.auth_business_users(text) FROM loyalty_worker;
REVOKE ALL ON FUNCTION app_private.auth_business_users_by_id(uuid) FROM loyalty_worker;
REVOKE ALL ON FUNCTION app_private.auth_platform_admin(text) FROM loyalty_worker;
REVOKE ALL ON FUNCTION app_private.register_business(text, text, text, text, text, text, text, text, text, text, text) FROM loyalty_worker;

REVOKE ALL ON FUNCTION app_private.claim_outbound_messages(integer) FROM loyalty_app;
REVOKE ALL ON FUNCTION app_private.complete_outbound_message(uuid, text, text, text, text, boolean) FROM loyalty_app;
REVOKE ALL ON FUNCTION app_private.requeue_stuck_messages() FROM loyalty_app;
REVOKE ALL ON FUNCTION app_private.list_active_business_ids() FROM loyalty_app;
REVOKE ALL ON FUNCTION app_private.create_platform_admin(text, text, text) FROM loyalty_app;
REVOKE ALL ON FUNCTION app_private.create_platform_admin(text, text, text) FROM loyalty_worker;

DO $$
DECLARE
  role_name text;
BEGIN
  EXECUTE format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO loyalty_app, loyalty_worker', current_database());
  -- Supabase PostgREST connects as these roles. Revoking PUBLIC also removes their CONNECT.
  FOREACH role_name IN ARRAY ARRAY[
    'authenticator', 'anon', 'authenticated', 'service_role',
    'supabase_admin', 'supabase_auth_admin', 'supabase_storage_admin',
    'supabase_functions_admin', 'supabase_replication_admin',
    'supabase_read_only_user', 'supabase_etl_admin', 'pgbouncer', 'dashboard_user'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), role_name);
    END IF;
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA app_private FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM anon, authenticated';
  END IF;
END
$$;
