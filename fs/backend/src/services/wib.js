const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function todayWib(now = new Date()) {
  return calendar.format(new Date(now));
}

export function isBeforeCutoff(session, deliveryDate, now = new Date()) {
  const date = typeof deliveryDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)
    ? deliveryDate : todayWib(deliveryDate);
  const time = session === 'morning' ? '00:00' : session === 'afternoon' ? '12:00' : null;
  return time !== null && new Date(now).getTime() < Date.parse(`${date}T${time}:00+07:00`);
}
