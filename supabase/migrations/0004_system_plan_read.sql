DROP POLICY subscriptions_owner ON subscriptions;

CREATE POLICY subscriptions_select ON subscriptions FOR SELECT
  USING (
    app_private.is_platform_admin()
    OR (
      app_private.in_business(business_id)
      AND app_private.actor_role() IN ('owner', 'system')
    )
  );
