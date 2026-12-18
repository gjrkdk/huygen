CREATE FUNCTION is_deleted_workspace(workspace uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (SELECT FROM "workspaces" WHERE "id" = workspace)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION refuse_to_change_a_finalised_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND is_deleted_workspace(OLD.workspace_id) THEN
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'Invoice % is finalised and cannot be changed or deleted.', OLD.number USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION refuse_to_change_the_lines_of_a_finalised_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND is_deleted_workspace(OLD.workspace_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    IF is_finalised_invoice(OLD.workspace_id, OLD.invoice_id) THEN
      RAISE EXCEPTION 'The lines of a finalised invoice cannot be changed or deleted.' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF is_finalised_invoice(NEW.workspace_id, NEW.invoice_id) THEN
      RAISE EXCEPTION 'A finalised invoice cannot get new lines.' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION refuse_to_change_a_stored_invoice_pdf() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND is_deleted_workspace(OLD.workspace_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT is_finalised_invoice(NEW.workspace_id, NEW.invoice_id) THEN
      RAISE EXCEPTION 'Only a finalised invoice has a stored PDF; a draft cannot get one.' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The stored PDF of an invoice cannot be changed or deleted.' USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION refuse_to_change_a_stored_invoice_xml() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND is_deleted_workspace(OLD.workspace_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT is_finalised_invoice(NEW.workspace_id, NEW.invoice_id) THEN
      RAISE EXCEPTION 'Only a finalised invoice has a stored XML; a draft cannot get one.' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The stored XML of an invoice cannot be changed or deleted.' USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION refuse_to_change_credited_time_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND is_deleted_workspace(OLD.workspace_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'The record of the time entries a credited invoice held cannot be changed or deleted.' USING ERRCODE = 'restrict_violation';
END
$$;
