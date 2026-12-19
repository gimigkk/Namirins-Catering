// Only the original browser may request an OTP after WAHA has resolved the sender.
export async function checkWhatsApp(api, signal) {
  const { data } = await api.googleStatus(signal);
  if (signal.aborted || !data.phone_hint) return null;
  if (data.otp_sent) return data;
  return (await api.googleOtp(null, signal)).data;
}
