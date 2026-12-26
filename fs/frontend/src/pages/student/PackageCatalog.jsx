import React from 'react';
import { Panel } from '../../components/Panel.jsx';
import { MenuShowcaseStrip } from '../../components/MenuPreferencePicker.jsx';
import { photo } from '../../lib/foodAssets';
import { deliveryDays, packagePhoto, selectedFirst } from '../../lib/catalog.js';

export function PackageCatalog({
  packages, catalogError, onRetry, initialPackageCode, isPreviewMode,
  pending, onStart, studentData,
}) {
  const selected = pkg => initialPackageCode && pkg.code?.toUpperCase() === initialPackageCode.toUpperCase();
  if (catalogError || !packages.length) {
    return (
      <Panel title="Paket Katering" bodyPad="md" role="status">
        <p>{catalogError ? 'Paket gagal dimuat. Periksa koneksi internetmu.' : 'Belum ada paket yang tersedia.'}</p>
        <button className="btn-ghost mt-3" disabled={Boolean(pending)} onClick={onRetry}>
          {pending === 'catalog' ? 'Memuat…' : 'Coba lagi'}
        </button>
      </Panel>
    );
  }

  return (
    <>
      <Panel title="Paket Katering" bodyClassName="package-list" ariaLabel="Katalog paket katering">
        {initialPackageCode && !packages.some(selected) && (
          <p className="p-4" role="status">Paket pilihanmu tidak tersedia. Silakan pilih paket lain.</p>
        )}
        {selectedFirst(packages, initialPackageCode).map(pkg => (
          <article key={pkg.id} className={selected(pkg) ? 'package-selected' : undefined}>
            <img loading="lazy" {...photo(packagePhoto(pkg), '90px')} alt="" />
            <div>
              {selected(pkg) && <small>Paket pilihanmu</small>}
              <h3>{pkg.name}</h3>
              <p>{pkg.meals_included} porsi · {pkg.sessions_allowed.map(s => s === 'morning' ? 'Pagi' : 'Sore').join(' & ')}</p>
              {pkg.meals_included > 0 && <p>Rp{Math.round(pkg.price_idr / pkg.meals_included).toLocaleString('id-ID')} per porsi</p>}
              <p>{deliveryDays(pkg.delivery_days ?? (isPreviewMode ? [1, 2, 3, 4, 5, 6, 7] : []))}</p>
            </div>
            <div className="package-action">
              <strong>Rp{pkg.price_idr.toLocaleString('id-ID')}</strong>
              <button type="button" disabled={Boolean(pending)}
                className={selected(pkg) ? 'btn-primary-blue' : 'btn-ghost'}
                onClick={() => onStart(pkg)}>
                {pending === 'package-' + pkg.id ? 'Membuka…' : 'Pilih Paket'}
              </button>
            </div>
          </article>
        ))}
      </Panel>
      <MenuShowcaseStrip options={studentData.menu_options} todayMenu={studentData.today_menu} />
    </>
  );
}
