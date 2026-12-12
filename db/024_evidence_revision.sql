BEGIN;
ALTER TABLE irbiam.readiness_evidence ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK(revision>=1),ADD COLUMN supersedes_id uuid;
ALTER TABLE irbiam.readiness_evidence DROP CONSTRAINT readiness_evidence_entity_id_release_ref_kind_item_code_key;
ALTER TABLE irbiam.readiness_evidence ADD UNIQUE(entity_id,release_ref,kind,item_code,revision),ADD UNIQUE(entity_id,supersedes_id),ADD FOREIGN KEY(entity_id,supersedes_id) REFERENCES irbiam.readiness_evidence(entity_id,id),ADD CHECK((revision=1 AND supersedes_id IS NULL) OR(revision>1 AND supersedes_id IS NOT NULL));
CREATE OR REPLACE FUNCTION irbiam.guard_readiness() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE previous irbiam.readiness_evidence%ROWTYPE;
BEGIN
 IF TG_OP='INSERT' THEN
 IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft evidence required' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.entity_id::text||':'||NEW.release_ref||':'||NEW.kind||':'||NEW.item_code,24));
 SELECT * INTO previous FROM irbiam.readiness_evidence WHERE entity_id=NEW.entity_id AND release_ref=NEW.release_ref AND kind=NEW.kind AND item_code=NEW.item_code ORDER BY revision DESC LIMIT 1;
 IF FOUND THEN
 IF previous.status<>'ACCEPTED' OR NEW.supersedes_id IS DISTINCT FROM previous.id THEN RAISE EXCEPTION 'latest accepted evidence required for retest' USING ERRCODE='23514'; END IF;
 NEW.revision=previous.revision+1;
 ELSE
 IF NEW.supersedes_id IS NOT NULL THEN RAISE EXCEPTION 'initial evidence cannot supersede' USING ERRCODE='23514'; END IF;NEW.revision=1;
 END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'ACCEPTED' THEN RAISE EXCEPTION 'invalid evidence transition' USING ERRCODE='23514'; END IF; END IF;
 RETURN NEW;
END $$;
-- New UAT evidence must belong to the reserved 600-ID pilot catalog.
-- NOT VALID preserves legacy rows for audit history; summary ignores out-of-catalog IDs.
ALTER TABLE irbiam.readiness_evidence ADD CONSTRAINT canonical_uat_id CHECK(kind<>'UAT' OR item_code~'^UAT-(00[1-9]|0[1-9][0-9]|[1-5][0-9][0-9]|600)$') NOT VALID;
ALTER TABLE irbiam.risk_event VALIDATE CONSTRAINT event_actor_check;
COMMIT;
