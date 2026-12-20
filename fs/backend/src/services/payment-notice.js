import { loadPaymentInfo } from './payment-proof.js';

const SESSION_DESTINATION = 'business-session';

export async function enqueuePaymentNotice(client, payment, config) {
  const { whatsapp_phone: phone } = await loadPaymentInfo(client, config);
  const destination = phone ? phone + '@c.us' : SESSION_DESTINATION;
  const body = [
    'Namirims · Bukti pembayaran perlu diperiksa',
    'Referensi ' + payment.reference_code,
    'Masuk sebagai admin untuk melihat bukti dan mencocokkan transaksi.',
    'https://namirims.raftfeed.dev/admin#proof=' + payment.subscription_id,
  ].join('\n');

  // Isolate operational alerts from customer chats and conversational memory.
  await client.query(`
    INSERT INTO outbox_messages (chat_key, wa_chat_id, body, kind, record_as_bot_turn, created_at)
    VALUES ($1, $2, $3, 'ADMIN_MANUAL', FALSE, clock_timestamp())
  `, ['payment:' + payment.subscription_id, destination, body]);
}

export async function paymentDestination(client, ae, row) {
  // Never dispatch a stale queued message after approval, rejection or replacement.
  const { rows } = await client.query(`
    SELECT (SELECT value FROM app_config WHERE key = 'payment_notification_phone') AS recipient
    FROM subscription_payments p
    JOIN subscriptions s ON s.id = p.subscription_id
    JOIN outbox_messages o ON o.id = $2
    WHERE p.subscription_id = $1 AND s.status = 'PENDING_PAYMENT'
      AND p.payment_status = 'SUBMITTED' AND p.proof_uploaded_at <= o.created_at
  `, [row.chat_key.slice('payment:'.length), row.id]);
  if (!rows.length) return null;
  // Resolve the private override on every attempt, including retries after a reset.
  const recipient = rows[0].recipient;
  if (recipient) {
    if (!/^628\d{7,12}$/.test(recipient)) throw new Error('Nomor penerima pembayaran tidak valid.');
    return recipient + '@c.us';
  }
  if (row.wa_chat_id !== SESSION_DESTINATION) return row.wa_chat_id;

  // Resolve an unconfigured business number through the paired WAHA session.
  // Do this in the worker, so checkout remains available when AE is offline.
  const session = await ae.getStatus();
  if (session?.status !== 'WORKING' || !/^62\d{8,13}$/.test(session.me_phone)) {
    throw new Error('WhatsApp bisnis belum terhubung.');
  }
  return session.me_phone + '@c.us';
}
