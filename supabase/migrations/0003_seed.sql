INSERT INTO roles (key, name, description) VALUES
  ('owner', 'Owner', 'Manages one business, its staff, billing, and settings.'),
  ('employee', 'Employee', 'Records purchases, looks up customers, and redeems rewards.');

INSERT INTO subscription_plans (key, name, price_cents, billing_interval, limits, features) VALUES
  (
    'starter',
    'Starter',
    1500,
    'month',
    '{"maxCustomers":300,"maxEmployees":2,"maxLocations":1,"maxAutomations":0}'::jsonb,
    '{"campaigns":false,"ai":false,"advancedAnalytics":false,"apiAccess":false}'::jsonb
  ),
  (
    'business',
    'Business',
    3500,
    'month',
    '{"maxCustomers":2000,"maxEmployees":10,"maxLocations":3,"maxAutomations":20}'::jsonb,
    '{"campaigns":true,"ai":false,"advancedAnalytics":true,"apiAccess":false}'::jsonb
  ),
  (
    'premium',
    'Premium',
    6900,
    'month',
    '{"maxCustomers":10000,"maxEmployees":50,"maxLocations":10,"maxAutomations":null}'::jsonb,
    '{"campaigns":true,"ai":true,"advancedAnalytics":true,"apiAccess":false}'::jsonb
  ),
  (
    'enterprise',
    'Enterprise',
    NULL,
    'custom',
    '{"maxCustomers":null,"maxEmployees":null,"maxLocations":null,"maxAutomations":null}'::jsonb,
    '{"campaigns":true,"ai":true,"advancedAnalytics":true,"apiAccess":true}'::jsonb
  );

INSERT INTO message_templates (business_id, channel, name, body, status, is_system) VALUES
  (
    NULL,
    'any',
    'Welcome',
    'Hi {{first_name}}, welcome to {{business_name}}. Your loyalty card is ready.',
    'approved',
    true
  ),
  (
    NULL,
    'any',
    'Reward progress',
    'Hi {{first_name}}, you have {{stamps_balance}} of {{stamps_required}} stamps at {{business_name}}. {{reward_name}} is the current reward.',
    'approved',
    true
  ),
  (
    NULL,
    'any',
    'We miss you',
    'Hi {{first_name}}, it has been a while since your last visit to {{business_name}}. Your balance is {{stamps_balance}} stamps and {{points_balance}} points.',
    'approved',
    true
  );
