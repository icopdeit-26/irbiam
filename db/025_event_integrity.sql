BEGIN;
CREATE FUNCTION irbiam.guard_event_lifecycle() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN
 IF NEW.status<>'DRAFT' OR NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE entity_id=NEW.entity_id AND id=NEW.maker_id AND role='RISK_REPORTER' AND active) THEN RAISE EXCEPTION 'draft and active risk reporter required' USING ERRCODE='23514'; END IF;
 ELSE
 IF OLD.status<>'DRAFT' OR NEW.status<>'VALIDATED' OR NEW.maker_id IS DISTINCT FROM OLD.maker_id OR NEW.validator_id=NEW.maker_id OR NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE entity_id=NEW.entity_id AND id=NEW.validator_id AND role='RISK_VALIDATOR' AND active) THEN RAISE EXCEPTION 'independent active risk validator required' USING ERRCODE='23514'; END IF;
 IF (NEW.entity_id,NEW.id,NEW.code,NEW.risk_id,NEW.event_type,NEW.occurred_at,NEW.reported_at,NEW.gross_idr,NEW.potential_idr) IS DISTINCT FROM (OLD.entity_id,OLD.id,OLD.code,OLD.risk_id,OLD.event_type,OLD.occurred_at,OLD.reported_at,OLD.gross_idr,OLD.potential_idr) THEN RAISE EXCEPTION 'event facts immutable' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER event_lifecycle_guard BEFORE INSERT OR UPDATE ON irbiam.risk_event FOR EACH ROW EXECUTE FUNCTION irbiam.guard_event_lifecycle();
COMMIT;
