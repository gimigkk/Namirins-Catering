ALTER TABLE users ADD COLUMN google_sub VARCHAR(255) UNIQUE,
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD CONSTRAINT users_login_method CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL),
  ADD CONSTRAINT users_google_student CHECK (google_sub IS NULL OR (role = 'STUDENT' AND phone_verified));
ALTER TABLE phone_otps DROP CONSTRAINT phone_otps_purpose_check,
  ADD COLUMN link_hash CHAR(64) UNIQUE,
  ADD COLUMN link_wamid TEXT UNIQUE,
  ALTER COLUMN phone DROP NOT NULL,
  ALTER COLUMN code_hash DROP NOT NULL,
  ADD CONSTRAINT phone_otps_purpose_check CHECK (purpose IN ('REGISTER','RESET_PASSWORD','GOOGLE_LINK')),
  ADD CONSTRAINT phone_otps_link_check CHECK (
    (purpose = 'GOOGLE_LINK') = (link_hash IS NOT NULL)
    AND (purpose = 'GOOGLE_LINK' OR (phone IS NOT NULL AND code_hash IS NOT NULL AND link_wamid IS NULL))
    AND (phone IS NOT NULL OR (code_hash IS NULL AND link_wamid IS NULL))
  );
