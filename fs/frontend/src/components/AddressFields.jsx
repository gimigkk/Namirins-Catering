import React from 'react';

export const PRESET_CLUSTERS = ['Asrama IPB', 'Asrama Cifor', 'Kost'];
export const OTHER_CLUSTER_VALUE = '__OTHER__';
const LANDMARK_SEP = ' | Patokan: ';

export function isAddressComplete(profile) {
  const cluster = String(profile?.dorm_cluster || '').trim();
  const room = String(profile?.room_detail || '').trim();
  return Boolean(cluster && cluster.toUpperCase() !== 'UNASSIGNED' && room);
}

export function parseAddressState(profile) {
  const rawCluster = String(profile?.dorm_cluster ?? '').trim();
  const rawDetail = String(profile?.room_detail ?? '').trim();
  const [detailPart, ...landmarkParts] = rawDetail.split(LANDMARK_SEP);
  const landmark = landmarkParts.join(LANDMARK_SEP).trim();

  if (!rawCluster || rawCluster.toUpperCase() === 'UNASSIGNED') {
    return {
      clusterChoice: '',
      customCluster: '',
      detail: detailPart.trim(),
      landmark,
    };
  }
  if (PRESET_CLUSTERS.includes(rawCluster)) {
    return {
      clusterChoice: rawCluster,
      customCluster: '',
      detail: detailPart.trim(),
      landmark,
    };
  }
  return {
    clusterChoice: OTHER_CLUSTER_VALUE,
    customCluster: rawCluster,
    detail: detailPart.trim(),
    landmark,
  };
}

export function serializeAddressState({ clusterChoice, customCluster, detail, landmark }) {
  const dorm_cluster = clusterChoice === OTHER_CLUSTER_VALUE
    ? String(customCluster || '').trim()
    : String(clusterChoice || '').trim();
  const cleanDetail = String(detail || '').trim();
  const cleanLandmark = String(landmark || '').trim();
  const room_detail = cleanDetail
    ? (cleanLandmark ? `${cleanDetail}${LANDMARK_SEP}${cleanLandmark}` : cleanDetail).slice(0, 255)
    : '';
  return { dorm_cluster, room_detail };
}

export function AddressFields({
  idPrefix = 'addr',
  value,
  onChange,
  required = false,
  clusterRef = null,
  customClusterRef = null,
  detailRef = null,
}) {
  const { clusterChoice, customCluster, detail, landmark } = value;
  const isOther = clusterChoice === OTHER_CLUSTER_VALUE;
  const isKost = clusterChoice === 'Kost';

  const set = (patch) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${idPrefix}-cluster`} className="block text-xs font-bold text-[#56332a] mb-1">
            Klaster Pengantaran {required ? <span className="text-[#741422]">*</span> : null}
          </label>
          <select
            ref={clusterRef}
            id={`${idPrefix}-cluster`}
            required={required}
            value={clusterChoice}
            onChange={(e) => set({ clusterChoice: e.target.value })}
            className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm bg-white"
          >
            <option value="">Pilih klaster</option>
            {PRESET_CLUSTERS.map((cluster) => (
              <option key={cluster} value={cluster}>{cluster}</option>
            ))}
            <option value={OTHER_CLUSTER_VALUE}>Lainnya (isi alamat lengkap)</option>
          </select>
        </div>

        {isOther ? (
          <div>
            <label htmlFor={`${idPrefix}-custom-cluster`} className="block text-xs font-bold text-[#56332a] mb-1">
              Nama Area / Tempat {required ? <span className="text-[#741422]">*</span> : null}
            </label>
            <input
              ref={customClusterRef}
              id={`${idPrefix}-custom-cluster`}
              type="text"
              maxLength={64}
              required={required}
              value={customCluster}
              onChange={(e) => set({ customCluster: e.target.value })}
              placeholder="Contoh: Apartemen, Perumahan, Kantor"
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
            />
          </div>
        ) : (
          <div>
            <label htmlFor={`${idPrefix}-detail`} className="block text-xs font-bold text-[#56332a] mb-1">
              {isKost ? 'Nama Kost & No. Kamar' : 'Kamar / Detail Lokasi'}{' '}
              {required ? <span className="text-[#741422]">*</span> : null}
            </label>
            <input
              ref={detailRef}
              id={`${idPrefix}-detail`}
              type="text"
              maxLength={isKost ? 180 : 64}
              required={required}
              value={detail}
              onChange={(e) => set({ detail: e.target.value })}
              placeholder={
                isKost
                  ? 'Contoh: Kost Melati Kamar 5'
                  : clusterChoice
                    ? 'Contoh: C1-204 atau Gedung A3 Lt. 2'
                    : 'Pilih klaster terlebih dahulu'
              }
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
            />
          </div>
        )}
      </div>

      {isOther && (
        <div>
          <label htmlFor={`${idPrefix}-full-address`} className="block text-xs font-bold text-[#56332a] mb-1">
            Alamat Lengkap {required ? <span className="text-[#741422]">*</span> : null}
          </label>
          <textarea
            ref={detailRef}
            id={`${idPrefix}-full-address`}
            rows={2}
            maxLength={180}
            required={required}
            value={detail}
            onChange={(e) => set({ detail: e.target.value })}
            placeholder="Jalan, nomor rumah/unit, RT/RW, kelurahan/kecamatan"
            className="w-full px-3 py-2.5 rounded-xl border border-[#d7b99e] text-sm resize-y"
          />
        </div>
      )}

      {(isOther || isKost) && (
        <div>
          <label htmlFor={`${idPrefix}-landmark`} className="block text-xs font-bold text-[#56332a] mb-1">
            {isOther ? 'Patokan Lokasi (opsional)' : 'Alamat / Patokan (opsional)'}
          </label>
          <input
            id={`${idPrefix}-landmark`}
            type="text"
            maxLength={60}
            value={landmark}
            onChange={(e) => set({ landmark: e.target.value })}
            placeholder={
              isOther
                ? 'Contoh: Pagar hitam depan minimarket'
                : 'Contoh: Gang Bara, sebelah warung makan'
            }
            className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
          />
        </div>
      )}
    </div>
  );
}
