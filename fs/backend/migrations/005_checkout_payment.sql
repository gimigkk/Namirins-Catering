-- Manual QRIS / WhatsApp checkout payment record and private proof storage.
CREATE TABLE subscription_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL UNIQUE REFERENCES subscriptions(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES users(id),
  reference_code VARCHAR(24) UNIQUE NOT NULL,
  amount_idr INT NOT NULL CHECK (amount_idr >= 0),
  payment_method VARCHAR(24) NOT NULL DEFAULT 'QRIS'
    CHECK (payment_method IN ('QRIS', 'WA_MANUAL')),
  payment_status VARCHAR(24) NOT NULL DEFAULT 'UNPAID'
    CHECK (payment_status IN ('UNPAID', 'SUBMITTED', 'VERIFIED', 'REJECTED')),
  proof_mime VARCHAR(32)
    CHECK (proof_mime IS NULL OR proof_mime IN ('image/jpeg', 'image/png', 'image/webp')),
  proof_bytes BYTEA,
  proof_size INT CHECK (proof_size IS NULL OR (proof_size > 0 AND proof_size <= 3145728)),
  proof_uploaded_at TIMESTAMPTZ,
  customer_note VARCHAR(300) NOT NULL DEFAULT '',
  reject_reason VARCHAR(300),
  verified_by UUID REFERENCES users(id),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT subscription_payments_proof_triplet CHECK (
    (proof_bytes IS NULL) = (proof_mime IS NULL)
    AND (proof_bytes IS NULL) = (proof_size IS NULL)
  )
);

CREATE INDEX idx_sub_payments_status ON subscription_payments(payment_status, proof_uploaded_at);
CREATE INDEX idx_sub_payments_customer ON subscription_payments(customer_id, created_at DESC);
