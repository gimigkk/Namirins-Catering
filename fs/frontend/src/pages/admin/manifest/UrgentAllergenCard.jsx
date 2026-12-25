import React from 'react';
import { AlertTriangle, FileText, MapPin } from 'lucide-react';
import { Avatar } from '../../../components/Avatar.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { IconChevronRight } from '../../../components/Icons.jsx';
import { formatCompactDate, formatDietarySummary } from './manifestUtils.js';

export function UrgentAllergenCard({ activeSafetyRows, allergenOrderCount, noteOnlyCount, date, onOpenRow }) {
    if (activeSafetyRows.length === 0) return null;
    const primary = activeSafetyRows[0];
    const safetyBuildingCount = new Set(
      activeSafetyRows.map((r) => r.dorm_cluster?.trim() || 'Tanpa gedung'),
    ).size;
    const title = activeSafetyRows.length === 1
      ? formatDietarySummary(primary)
      : `${activeSafetyRows.length} porsi perlu perhatian`;
    const desc = activeSafetyRows.length === 1
      ? `${primary.room_detail} — pastikan bahan terpisah saat memasak.`
      : activeSafetyRows
          .slice(0, 2)
          .map((r) => `${r.full_name} (${r.room_detail}): ${formatDietarySummary(r)}`)
          .join(' · ')
          + (activeSafetyRows.length > 2 ? ` +${activeSafetyRows.length - 2} lainnya` : '');

    return (
      <Panel
        tone="danger"
        ariaLabel="Perhatian alergi dan pantangan"
        bodyPad="sm"
        bodyClassName="gap-2"
        footer={
          <div className="manifest-urgent-meta">
            <span className="manifest-urgent-counters">
              <span className="manifest-urgent-counter" title={`${allergenOrderCount} alergi`}>
                <AlertTriangle className="w-3.5 h-3.5 text-[#b42318]" aria-hidden="true" />
                {allergenOrderCount}
              </span>
              <span className="manifest-urgent-counter" title={`${Math.max(0, noteOnlyCount)} catatan`}>
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                {Math.max(0, noteOnlyCount)}
              </span>
              <span className="manifest-urgent-counter" title={`${safetyBuildingCount} gedung`}>
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                {safetyBuildingCount}
              </span>
            </span>
            <span>{formatCompactDate(date)}</span>
          </div>
        }
      >
        <p className="manifest-urgent-title">{title}</p>
        <p className="manifest-urgent-desc">{desc}</p>
        <div className="manifest-urgent-foot-inner">
          <div className="manifest-urgent-who">
            <div className="manifest-avatar-stack">
              {activeSafetyRows.slice(0, 4).map((row) => (
                <Avatar key={row.id} name={row.full_name} size="sm" />
              ))}
            </div>
            <span className="manifest-urgent-name">
              {activeSafetyRows.length === 1
                ? primary.full_name
                : `${primary.full_name} +${activeSafetyRows.length - 1}`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenRow(primary.id)}
            className="manifest-urgent-btn"
          >
            <span>{allergenOrderCount > 0 ? 'Wajib cek' : 'Lihat'}</span>
            <IconChevronRight className="w-3.5 h-3.5 text-[#7c534c]" />
          </button>
        </div>
      </Panel>
    );
}
