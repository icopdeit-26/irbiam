BEGIN;
-- Follow-up to 032: preserve the historical migration checksum and fail closed
-- when the migration role cannot inspect all entities under FORCE RLS.
SET LOCAL row_security = off;
DO $$
BEGIN
 IF EXISTS(
  SELECT 1 FROM irbiam.plan_change c
  LEFT JOIN irbiam.audit_plan p ON p.entity_id=c.entity_id AND p.id=c.new_plan_id
  WHERE c.status='APPROVED'
    AND (p.id IS NULL OR p.status IS DISTINCT FROM 'APPROVED'
         OR p.checker_id IS DISTINCT FROM c.checker_id)
 ) THEN
  RAISE EXCEPTION 'historical plan change reconciliation required' USING ERRCODE='23514';
 END IF;
END $$;
COMMIT;
