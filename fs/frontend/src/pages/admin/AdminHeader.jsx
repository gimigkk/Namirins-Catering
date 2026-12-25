export function AdminHeader({ illustration, preview, subtitle, children }) {
  return (
    <header className="admin-heading">
      <div className="min-w-0">
        {preview && (
          <p className="mb-1 text-xs font-medium text-[#755347]">
            Mode contoh
          </p>
        )}
        <h1>{children}</h1>
        {subtitle && <p className="admin-heading-sub">{subtitle}</p>}
      </div>
      {illustration && <img src={illustration} alt="" fetchPriority="high" />}
    </header>
  );
}
