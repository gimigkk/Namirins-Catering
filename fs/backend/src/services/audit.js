// Read-only audit projection: no 13th table, no writes.
const AUDIT_LOGS_SQL = `
  SELECT id, source, title, detail, actor, timestamp
  FROM (
    SELECT
      'hitl:' || d.id::text AS id,
      CASE WHEN d.status = 'APPROVED' THEN 'HITL_APPROVE' ELSE 'HITL_REJECT' END AS source,
      CASE WHEN d.status = 'APPROVED' THEN 'Draf HITL Disetujui' ELSE 'Draf HITL Ditolak' END
        || COALESCE(' · ' || customer.full_name, '') AS title,
      'Aksi ' || COALESCE((
        SELECT string_agg(COALESCE(item->>'urgent_resolution', item->>'action'), ', ' ORDER BY n)
        FROM jsonb_array_elements(d.approved_actions) WITH ORDINALITY AS actions(item, n)
      ), d.ai_action) || ' (' || d.status || ')' AS detail,
      COALESCE(actor.full_name, 'Sistem') AS actor,
      d.resolved_at AS timestamp
    FROM hitl_drafts d
    LEFT JOIN users customer ON customer.id = d.customer_id
    LEFT JOIN users actor ON actor.id = d.resolved_by
    WHERE d.resolved_at IS NOT NULL

    UNION ALL

    SELECT
      'subscription:' || s.id::text AS id,
      'SUBSCRIPTION' AS source,
      'Langganan Diaktifkan · ' || u.full_name AS title,
      p.name || ' (' || s.total_meals || ' porsi)' AS detail,
      COALESCE(actor.full_name, 'Sistem') AS actor,
      s.approved_at AS timestamp
    FROM subscriptions s
    JOIN users u ON u.id = s.customer_id
    JOIN packages p ON p.id = s.package_id
    LEFT JOIN users actor ON actor.id = s.approved_by
    WHERE s.approved_at IS NOT NULL

    UNION ALL

    SELECT
      'delivery:' || d.id::text AS id,
      'ADMIN_MANUAL' AS source,
      'Override Manual · ' || u.full_name AS title,
      'Status ' || d.session || ' ' || to_char(d.delivery_date, 'YYYY-MM-DD')
        || ' diubah ke ' || d.status AS detail,
      'Admin Dapur' AS actor,
      d.updated_at AS timestamp
    FROM catering_deliveries d
    JOIN users u ON u.id = d.customer_id
    WHERE d.source = 'ADMIN_MANUAL'
  ) logs
  ORDER BY timestamp DESC
  LIMIT $1
`;

export async function listAuditLogs(db, limit = 50) {
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 200) : 50;
  const { rows } = await db.query(AUDIT_LOGS_SQL, [safeLimit]);
  return rows;
}
