import { IconArrowLeft } from '../../components/Icons.jsx';

export function AdminHeader({ onBack, backLabel = 'Kembali ke Beranda', illustration, preview, subtitle, children }) {
  return (
    <header className="admin-heading">
      <div className="min-w-0">
        {(onBack || preview) && (
          <div className="flex items-center gap-2 mb-1 lg:mb-1.5">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label={backLabel}
                className="lg:hidden -ml-2.5 size-11 grid place-items-center rounded-full text-[#361413] hover:bg-black/5 transition-colors"
              >
                <IconArrowLeft className="size-6" />
              </button>
            )}
            {preview && (
              <span className="text-xs font-medium text-[#755347]">
                Mode contoh
              </span>
            )}
          </div>
        )}
        <h1>{children}</h1>
        {subtitle && <p className="admin-heading-sub">{subtitle}</p>}
      </div>
      {illustration && <img src={illustration} alt="" fetchPriority="high" />}
    </header>
  );
}
