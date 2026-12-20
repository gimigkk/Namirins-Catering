import { IconArrowLeft } from '../../components/Icons.jsx';

export function AdminHeader({ onBack, backLabel = 'Kembali ke Beranda', illustration, preview, subtitle, children }) {
  return (
    <header className="admin-heading">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <button type="button" onClick={onBack} aria-label={backLabel}
            className="-ml-2.5 size-11 grid place-items-center rounded-full text-black hover:bg-black/5">
            <IconArrowLeft className="size-6" />
          </button>
          {preview && <span className="text-xs font-semibold text-black">Pratinjau</span>}
        </div>
        <h1>{children}</h1>
        {subtitle && <p className="admin-heading-sub">{subtitle}</p>}
      </div>
      {illustration && <img src={illustration} alt="" fetchPriority="high" />}
    </header>
  );
}
