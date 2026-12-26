import React from 'react';
import { MapPin, Sunrise, Sunset } from 'lucide-react';
import { photo } from '../../lib/foodAssets';
import { packagePhoto } from '../../lib/catalog.js';
import { MenuThumb } from '../../components/MenuThumb.jsx';
import { Panel } from '../../components/Panel.jsx';
import { todayWibIso } from '../../lib/wib.js';
import { DEFAULT_SKIP_CUTOFFS, formatSkipCutoffLabel, isBeforeSkipCutoff } from '../../student/skip-cutoff.mjs';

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
  const total = Math.max(0, subscription.total_meals || 0);
  const cellCount = total > 40 ? 20 : total;
  const filledCells = total > 40 ? Math.round(20 * remaining / total) : remaining;
  const matrixCols = cellCount <= 12 ? 4 : cellCount <= 25 ? 5 : cellCount <= 36 ? 6 : 8;
  const plan = packages.find(pkg => pkg.id === subscription.package_id);
  const location = profile.room_detail || (profile.dorm_cluster !== 'UNASSIGNED' && profile.dorm_cluster);

  return (
    <Panel nested={false} ariaLabel="Ringkasan kuota mahasiswa" className="student-quota">
      <img
        className="quota-flare-img"
        {...photo(plan?.sessions_allowed?.length ? packagePhoto(plan) : 'hero-cutout-3', '190px')}
        alt=""
        aria-hidden="true"
      />
      <div className="quota-data">
        <div className="quota-copy">
          <h2>{subscription.package_name}</h2>
          <p><strong>{remaining}</strong> <span>dari {total}<br /> porsi tersisa</span></p>
          {scheduled.length !== remaining && <small>{scheduled.length} porsi terjadwal di semua paket</small>}
        </div>
        {(cellCount > 0 || location) && (
          <div className="quota-side">
            {cellCount > 0 && (
              <div
                className="quota-matrix"
                style={{ '--quota-cols': matrixCols }}
                role="meter"
                aria-label="Sisa kuota paket aktif"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={remaining}
              >
                {Array.from({ length: cellCount }, (_, i) => (
                  <span key={i} className="quota-matrix-cell" data-filled={i < filledCells} />
                ))}
              </div>
            )}
            {location && <div className="quota-address"><MapPin size={14} aria-hidden="true" />{location}</div>}
          </div>
        )}
      </div>
    </Panel>
  );
}

const statuses = {
  SCHEDULED: 'Terjadwal',
  DELIVERED: 'Terkirim',
  SKIPPED: 'Dilewati',
  CANCELLED: 'Dibatalkan',
};

function MealRow({ item, pending, skipCutoffs, onChange }) {
  const morning = item.session === 'morning';
  const Icon = morning ? Sunrise : Sunset;
  const skipped = item.status === 'SKIPPED';
  const editable = skipped || item.status === 'SCHEDULED';
  const expired = editable && !isBeforeSkipCutoff(item.delivery_date, item.session, new Date(), skipCutoffs);
  const cutoffText = formatSkipCutoffLabel(skipCutoffs, item.session, { dot: true });
  return (
    <li>
      {item.menu_item ? (
        <MenuThumb item={item.menu_item} size="sm" sizes="88px" className="meal-row-thumb" />
      ) : (
        <Icon size={21} aria-hidden="true" />
      )}
      <div className="meal-row-copy min-w-0">
        <strong className="flex items-center gap-1.5">
          {item.menu_item && <Icon size={14} aria-hidden="true" className="shrink-0 text-[#65524b]" />}
          <span>{morning ? 'Makan Pagi' : 'Makan Sore'}</span>
        </strong>
        {item.menu_item?.name && (
          <p className="text-[13px] font-semibold text-[#2c1714] truncate">{item.menu_item.name}</p>
        )}
        <p>{statuses[item.status] || item.status}{editable && (expired ? ' · Batas skip terlewat'
          : ` · Sebelum ${cutoffText}`)}</p>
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

export function StudentSchedule({ deliveries, pending, skipCutoffs = DEFAULT_SKIP_CUTOFFS, onChange, onChoose }) {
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
            <MealRow key={item.id} item={item} pending={pending} skipCutoffs={skipCutoffs} onChange={onChange} />)}
        </ul>
      </Panel>
    );
  }

  return (
    <section className="student-stack" aria-label="Kalender makan mahasiswa">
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
