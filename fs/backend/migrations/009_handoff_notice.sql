ALTER TABLE outbox_messages
  DROP CONSTRAINT outbox_messages_kind_check,
  ADD CONSTRAINT outbox_messages_kind_check
    CHECK (kind IN ('APPROVE_RECEIPT', 'AGENT_BOT_REPLY', 'HANDOFF_NOTICE', 'ADMIN_MANUAL'));
