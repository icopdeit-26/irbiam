BEGIN;
ALTER TABLE irbiam_identity.account ADD COLUMN mfa_secret_encrypted text, ADD COLUMN mfa_last_step bigint,
 ADD CONSTRAINT mfa_state CHECK(mfa_last_step IS NULL OR (mfa_secret_encrypted IS NOT NULL AND mfa_last_step>=0));
GRANT UPDATE(mfa_last_step) ON irbiam_identity.account TO irbiam_app;
COMMIT;
