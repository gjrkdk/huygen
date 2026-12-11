CREATE UNIQUE INDEX "workspaces_peppol_company_id_index" ON "workspaces" USING btree ("peppol_company_id");--> statement-breakpoint
CREATE FUNCTION current_peppol_company_id() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('huygen.peppol_company_id', true), '')
$$;
--> statement-breakpoint
CREATE POLICY own_peppol_company ON workspaces FOR SELECT USING (peppol_company_id = current_peppol_company_id());
