ALTER TABLE hitl_drafts
  ADD COLUMN approved_actions JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(approved_actions) = 'array'),
  ADD COLUMN owner_takeover BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE hitl_drafts SET owner_takeover = TRUE, version = version + 1
WHERE ai_action = 'ESCALATE_OWNER' AND status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED');

CREATE UNIQUE INDEX uq_owner_takeover ON hitl_drafts(chat_key) WHERE owner_takeover;
