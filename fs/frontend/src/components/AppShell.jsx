import React, { useState } from 'react';
import { useAdminHighlight } from './useAdminHighlight.js';
import namirimsLogo from '../assets/namirims-logo.png';
import {
  IconHome,
  IconInbox,
  IconClipboardList,
  IconUser,
  IconSliders,
  IconSidebarToggle,
} from './Icons.jsx';

const NAV_ITEMS = [
  { id: 'home', label: 'Beranda', icon: IconHome },
  { id: 'queue', label: 'Antrean', icon: IconInbox },
  { id: 'manifest', label: 'Manifes', icon: IconClipboardList },
  { id: 'customers', label: 'Pelanggan', icon: IconUser },
  { id: 'settings', label: 'Bot', icon: IconSliders },
];

export function AppShell({
  activeTab,
  onSelectTab,
  pendingCount,
  portalMode,
  onTogglePortalMode,
  isPreviewMode,
  hideMobileNav = false,
  children,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const railHighlight = useAdminHighlight();
  const mobileHighlight = useAdminHighlight();

  return (
    <div className="app-layout">
      {/* Desktop persistent left rail (R-24, R-39, antislop-ui Scaffold Sidebar rules) */}
      {portalMode === 'admin' && (
        <aside
          className="desktop-rail"
          style={{ width: collapsed ? 84 : 248 }}
          aria-label="Navigasi utama desktop"
        >
          <div
            className={`flex ${collapsed ? 'flex-col items-center gap-3' : 'items-center justify-between gap-2'} px-1 pb-5 border-b border-white/10`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={namirimsLogo}
                alt="Logo Namirims Catering"
                width={38}
                height={38}
                className="w-[38px] h-[38px] object-contain shrink-0 select-none"
              />
              {!collapsed && (
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-white tracking-tight truncate">
                    Namirims Catering
                  </p>
                  <p className="text-xs text-[#FFE896] truncate">
                    {isPreviewMode ? 'Portal Dapur · Pratinjau' : 'Portal Dapur · Online'}
                  </p>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Buka sidebar navigasi' : 'Ringkas sidebar navigasi'}
              className="w-11 h-11 rounded-xl text-[#FFE896] hover:bg-white/10 inline-flex items-center justify-center shrink-0"
            >
              <IconSidebarToggle className="w-5 h-5" />
            </button>
          </div>

          <nav className="mt-5 flex-1 flex flex-col gap-1.5" aria-label="Menu Admin">
            {!collapsed && (
              <span className="px-3 pb-1 text-[11px] font-bold tracking-wider uppercase text-[#FFE896]/75">
                Operasional
              </span>
            )}
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  title={collapsed ? item.label : undefined}
                  className={`rail-nav-btn ${collapsed ? 'justify-center px-0' : ''}`}
                >
                  {isActive && <span ref={railHighlight} className="admin-highlight" aria-hidden="true" />}
                  <span className="relative inline-flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                    {item.id === 'queue' && pendingCount > 0 && (
                      <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C81D08] text-white text-[10px] font-extrabold inline-flex items-center justify-center">
                        {pendingCount}
                      </span>
                    )}
                  </span>
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>

          {isPreviewMode && <div className="pt-4 border-t border-white/10">
            <button
              type="button"
              onClick={onTogglePortalMode}
              className="w-full min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-[#FFF8EB] text-xs font-bold inline-flex items-center justify-center gap-2"
              aria-label="Buka Portal Mahasiswa"
            >
              <IconUser className="w-4 h-4 shrink-0" />
              {!collapsed && <span>Portal Mahasiswa</span>}
            </button>
          </div>}
        </aside>
      )}

      <main className="app-main" id="main-content">
        {children}
      </main>

      {/* Mobile & Tablet Floating Dark Capsule Bottom Nav (5 primary tabs) */}
      {portalMode === 'admin' && !hideMobileNav && (
        <div className="floating-nav-wrap">
          <nav className="floating-nav" aria-label="Navigasi utama">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={item.label}
                  className="floating-nav-btn"
                >
                  {isActive && <span ref={mobileHighlight} className="admin-highlight" aria-hidden="true" />}
                  <span className="relative inline-flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                    {item.id === 'queue' && pendingCount > 0 && (
                      <span
<<<<<<< HEAD
                        className="absolute -top-1 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#C42424] text-white text-[9px] font-extrabold inline-flex items-center justify-center"
=======
                        className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C81D08] text-white text-[10px] font-extrabold inline-flex items-center justify-center"
>>>>>>> origin/landing-page
                        aria-label={`${pendingCount} antrean menunggu`}
                      >
                        {pendingCount}
                      </span>
                    )}
                  </span>
                  <span className="truncate max-w-full">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      )}
    </div>
  );
}
