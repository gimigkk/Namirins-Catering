import React from 'react';
import { MapPin, Sunrise, Sunset } from 'lucide-react';
import { photo } from '../../lib/foodAssets';
import { packagePhoto } from '../../lib/catalog.js';
import { Panel } from '../../components/Panel.jsx';
import { todayWibIso } from '../../lib/wib.js';
import { isBeforeSkipCutoff } from '../../student/skip-cutoff.mjs';

export function QuotaCard({ studentData, packages, onChoose }) {
  const { subscription, profile, deliveries } = studentData;
  if (!subscription) {
    return (
      <Panel nested={false} className="quota-empty">
        <h2>Belum ada paket aktif</h2>
        {onChoose && <button className="btn-primary-blue" onClick={onChoose}>Pilih Paket</button>}
      </Panel>
    );
  }
  // Quota is derived from scheduled meals. Other subscriptions keep their own totals.
  const scheduled = deliveries.filter(d => d.status === 'SCHEDULED');
  const remaining = scheduled.filter(d => !d.subscription_id || d.subscription_id === subscription.id).length;
  const plan = packages.find(pkg => pkg.id === subscription.package_id);
  const location = profile.room_detail || (profile.dorm_cluster !== 'UNASSIGNED' && profile.dorm_cluster);

  return (
    <Panel nested={false} ariaLabel="Ringkasan kuota mahasiswa" className="student-quota">
      <div className="quota-data">
        <img {...photo(plan?.sessions_allowed?.length ? packagePhoto(plan) : 'hero-cutout-3', '160px')} alt="" />
        <h2>{subscription.package_name}</h2>
        <p><strong>{remaining}</strong> <span>dari {subscription.total_meals}<br /> porsi tersisa</span></p>
        {scheduled.length !== remaining && <small>{scheduled.length} porsi terjadwal di semua paket</small>}
        {subscription.total_meals > 0 && (
          <div className="home-skip-meter-cells" role="meter" aria-label="Sisa kuota paket aktif"
            aria-valuemin={0} aria-valuemax={subscription.total_meals} aria-valuenow={remaining}>
            {Array.from({ length: 20 }, (_, i) => (
              <span key={i} className="home-skip-meter-cell"
                data-filled={i < Math.round(20 * remaining / subscription.total_meals)} />
            ))}
          </div>
        )}
      </div>
      {location && <div className="quota-address"><MapPin size={16} aria-hidden="true" />{location}</div>}
    </Panel>
  );
}

const statuses = {
  SCHEDULED: 'Terjadwal',
  DELIVERED: 'Terkirim',
  SKIPPED: 'Dilewati',
  CANCELLED: 'Dibatalkan',
};

function MealRow({ item, pending, onChange }) {
  const morning = item.session === 'morning';
  const Icon = morning ? Sunrise : Sunset;
  const skipped = item.status === 'SKIPPED';
  const editable = skipped || item.status === 'SCHEDULED';
  const expired = editable && !isBeforeSkipCutoff(item.delivery_date, item.session);
  return (
    <li>
      <Icon size={21} aria-hidden="true" />
      <div>
        <strong>{morning ? 'Makan Pagi' : 'Makan Sore'}</strong>
        <p>{statuses[item.status] || item.status}{editable && (expired ? ' · Batas skip terlewat'
          : morning ? ' · Sebelum 00.00 WIB' : ' · Sebelum 12.00 WIB')}</p>
      </div>
      {editable && (
        <button type="button" className={skipped ? 'btn-primary-blue' : 'btn-ghost'}
          disabled={expired || Boolean(pending)} onClick={() => onChange(item)}>
          {pending === 'delivery-' + item.id ? 'Memproses…' : skipped ? 'Batalkan Skip' : 'Skip Sesi'}
        </button>
      )}
    </li>
  );
}

const dateFormat = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta',
});

export function StudentSchedule({ deliveries, pending, onChange, onChoose }) {
  if (!deliveries.length) {
    return (
      <Panel title="Jadwal Makan" bodyPad="md">
        <p>Belum ada jadwal makan.</p>
        {onChoose && <button className="btn-ghost mt-3" onClick={onChoose}>Lihat Paket Katering</button>}
      </Panel>
    );
  }

  const today = todayWibIso();
  const days = new Map();
  for (const meal of deliveries) {
    if (!days.has(meal.delivery_date)) days.set(meal.delivery_date, []);
    days.get(meal.delivery_date).push(meal);
  }
  const dates = Array.from(days.keys()).sort();
  const upcoming = dates.filter(date => date >= today);
  const previous = dates.filter(date => date < today).reverse();

  function renderDay(date) {
    const items = days.get(date);
    return (
      <Panel key={date} className="meal-day" header={(
        <div className="meal-date">
          <h3>{dateFormat.format(new Date(date + 'T00:00:00+07:00'))}</h3>
          {date === today && <span>Hari ini</span>}
        </div>
      )}>
        <ul>
          {items.sort((a, b) => Number(b.session === 'morning') - Number(a.session === 'morning')).map(item =>
            <MealRow key={item.id} item={item} pending={pending} onChange={onChange} />)}
        </ul>
      </Panel>
    );
  }

  return (
    <section className="student-stack" aria-label="Kalender makan mahasiswa">
      <div className="skip-info">
        <h2>Jadwal makan</h2>
        <p>Skip satu sesi untuk memindahkan porsinya ke akhir jadwal.</p>
      </div>
      {upcoming.map(renderDay)}
      {!upcoming.length && <p className="p-4">Belum ada pengantaran berikutnya.</p>}
      {previous.length > 0 && (
        <details open={!upcoming.length} className="meal-history">
          <summary>Riwayat pengantaran ({previous.length} hari)</summary>
          {previous.map(renderDay)}
        </details>
      )}
    </section>
  );
}
