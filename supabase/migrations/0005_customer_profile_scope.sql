-- Profile fields that a business can see live on customer_business_memberships.
-- The shared customers row keeps only the phone number so one business cannot
-- read a name, email, or birthday collected by another business.

CREATE OR REPLACE FUNCTION app_private.keep_customer_profile_on_membership()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = app_private, public
AS $$
BEGIN
  NEW.first_name := 'Member';
  NEW.last_name := 'Member';
  NEW.email := NULL;
  NEW.birthday := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS customers_profile_is_per_business ON customers;
CREATE TRIGGER customers_profile_is_per_business
  BEFORE INSERT OR UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION app_private.keep_customer_profile_on_membership();

UPDATE customers
SET first_name = 'Member', last_name = 'Member', email = NULL, birthday = NULL
WHERE first_name <> 'Member' OR last_name <> 'Member' OR email IS NOT NULL OR birthday IS NOT NULL;
