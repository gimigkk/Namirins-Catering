import React from 'react';
import { Search } from 'lucide-react';
import { Avatar } from '../../../components/Avatar.jsx';
import { DietaryBadges } from '../../../components/DietaryBadges.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { SegmentedControl } from '../../../components/SegmentedControl.jsx';
import { IconPencil, IconPlus } from '../../../components/Icons.jsx';

export function CustomerDirectoryPanel({
  customers,
  filteredCustomers,
  quotaStats,
  query,
  setQuery,
  custFilter,
  setCustFilter,
  onOpenProfile,
  onOpenEdit,
  onOpenAdd,
}) {
  return (
        <Panel
          ariaLabel="Daftar pelanggan"
          className="cust-enter"
          toolbar={
            <div className="cust-toolbar">
              <div className="cust-chips">
                <SegmentedControl
                  mode="group"
                  size="sm"
                  ariaLabel="Filter pelanggan"
                  className="cust-filter-tabs"
                  value={custFilter}
                  onChange={setCustFilter}
                  options={[
                    { id: 'all', label: `Semua (${customers.length})` },
                    { id: 'allergy', label: `Alergi (${quotaStats.allergy})`, tone: 'danger' },
                    { id: 'low', label: `Sisa ≤ 3 (${quotaStats.low})` },
                    { id: 'exhausted', label: `Habis (${quotaStats.exhausted})` },
                  ]}
                />
              </div>

              <div className="cust-search-row">
                <div className="cust-search-wrap">
                  <label htmlFor="customer-search" className="sr-only">
                    Cari nama, asrama, alergi, atau nomor WhatsApp pelanggan
                  </label>
                  <Search className="cust-search-icon" aria-hidden="true" />
                  <input
                    id="customer-search"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Nama, kamar, WA..."
                    className="cust-search-input"
                  />
                </div>

                {onOpenAdd && (
                  <button
                    type="button"
                    onClick={onOpenAdd}
                    aria-label="Tambah Pelanggan"
                    className="btn-primary-blue cust-add-mobile text-xs"
                  >
                    <IconPlus className="w-4 h-4 shrink-0" />
                    <span>Tambah</span>
                  </button>
                )}
              </div>
            </div>
          }
        >
            {filteredCustomers.length === 0 ? (
              <div className="cust-empty">
                <p className="text-sm font-semibold text-[#361413]">
                  {query.trim() || custFilter !== 'all'
                    ? 'Tidak ada pelanggan sesuai filter.'
                    : 'Belum ada pelanggan.'}
                </p>
                {(custFilter !== 'all' || query.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustFilter('all');
                      setQuery('');
                    }}
                    className="cust-reset-btn"
                  >
                    Reset filter
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="cust-ledger-head" aria-hidden="true">
                  <span>Pelanggan</span>
                  <span>Kamar</span>
                  <span>Paket &amp; Catatan</span>
                  <span className="text-right">Sisa Porsi</span>
                  <span />
                </div>

                <ul className="cust-ledger-list">
                  {filteredCustomers.map((cust) => {
                    const quota = cust.remaining_quota ?? 0;
                    const tone = quota <= 0 ? 'out' : quota <= 3 ? 'low' : 'ok';
                    const totalTicks = 8;
                    const filledTicks = quota <= 0
                      ? 0
                      : Math.max(1, Math.min(totalTicks, Math.round((quota / quotaStats.maxQuota) * totalTicks)));
                    return (
                      <li key={cust.id} className="cust-ledger-item">
                        <div className="cust-ledger-row">
                          <button
                            type="button"
                            onClick={() => onOpenProfile(cust.id)}
                            className="cust-ledger-main"
                          >
                            <div className="cust-ledger-identity">
                              <Avatar name={cust.full_name} size="md" />
                              <div className="min-w-0 flex-1 grid gap-0.5">
                                <span className="cust-name-line">
                                  <span className="cust-name">{cust.full_name}</span>
                                  <span className="cust-mobile-badge">
                                    <DietaryBadges allergens={cust.allergens} dietaryNotes={cust.dietary_notes} />
                                  </span>
                                </span>
                                {cust.phone && <span className="cust-name-phone">{cust.phone}</span>}
                                <span className="cust-sub-mobile">
                                  {cust.room_detail} · {String(cust.package_name || '').replace(/^Paket\s+/i, '')}
                                </span>
                              </div>
                            </div>

                            <div className="cust-col-room">
                              <span className="cust-room-main">{cust.room_detail}</span>
                            </div>

                            <div className="cust-col-pkg">
                              <span className="cust-pkg-name">{cust.package_name}</span>
                              <DietaryBadges allergens={cust.allergens} dietaryNotes={cust.dietary_notes} />
                            </div>
                          </button>

                          <div className="cust-ledger-right">
                            <div
                              className="cust-punch-col"
                              title={`Sisa ${quota} porsi`}
                              aria-label={`Sisa ${quota} porsi`}
                            >
                              <span className="cust-quota-label" data-tone={tone}>
                                {quota <= 0 ? 'Habis' : `Sisa ${quota}`}
                              </span>
                              <span className="cust-punch-ticks" aria-hidden="true">
                                {Array.from({ length: totalTicks }, (_, idx) => (
                                  <span
                                    key={idx}
                                    className="cust-punch-tick"
                                    data-filled={idx < filledTicks ? 'true' : 'false'}
                                    data-tone={tone}
                                  />
                                ))}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => onOpenEdit(cust)}
                              aria-label={`Edit ${cust.full_name}`}
                              className="cust-edit-btn"
                            >
                              <IconPencil className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
        </Panel>
  );
}
