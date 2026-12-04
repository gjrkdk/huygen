DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'huygen_app') THEN
    CREATE ROLE huygen_app NOLOGIN;
  END IF;
END
$$;
--> statement-breakpoint
GRANT huygen_app TO CURRENT_USER;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO huygen_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO huygen_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO huygen_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO huygen_app;
--> statement-breakpoint
CREATE FUNCTION current_workspace_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('huygen.workspace_id', true), '')::uuid
$$;
--> statement-breakpoint
CREATE FUNCTION current_member_user_id() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('huygen.user_id', true), '')
$$;
--> statement-breakpoint
CREATE FUNCTION isolate_by_workspace(target regclass, workspace_column name DEFAULT 'workspace_id') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
  EXECUTE format('CREATE POLICY workspace_isolation ON %s USING (%I = current_workspace_id())', target, workspace_column);
END
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION isolate_by_workspace(regclass, name) FROM PUBLIC;
--> statement-breakpoint
SELECT isolate_by_workspace('workspaces', 'id');
--> statement-breakpoint
SELECT isolate_by_workspace('members');
--> statement-breakpoint
CREATE POLICY own_memberships ON members FOR SELECT USING (user_id = current_member_user_id());
