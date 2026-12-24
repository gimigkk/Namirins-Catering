import React, { useState } from 'react';
import namirimsLogo from '../assets/namirims-emas.png';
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
  { id: 'manifest', label: 'Daftar Masak', mobileLabel: 'Masak', icon: IconClipboardList },
  { id: 'customers', label: 'Pelanggan', icon: IconUser },
  { id: 'settings', label: 'Konfigurasi', icon: IconSliders },
];

export function AppShell({
  activeTab,
  onSelectTab,
  pendingCount,
  portalMode,
  onTogglePortalMode,
  isPreviewMode,
  children,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const activeIndex = NAV_ITEMS.findIndex((item) => item.id === activeTab);

  const renderRailItems = (masked) => NAV_ITEMS.map((item) => {
    const Control = masked ? 'span' : 'button';
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    return (
      <Control
        key={item.id}
        type={masked ? undefined : 'button'}
        onClick={masked ? undefined : () => onSelectTab(item.id)}
        aria-current={isActive ? 'page' : undefined}
        aria-label={!collapsed ? undefined : item.id === 'queue' && pendingCount > 0 ? `${pendingCount} menunggu, ${item.label}` : item.label}
        title={collapsed ? item.label : undefined}
        className={`rail-nav-btn ${collapsed ? 'justify-center px-0' : ''}`}
      >
        <span className="relative inline-flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" />
          {item.id === 'queue' && pendingCount > 0 && collapsed && (
            <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C42424] text-white text-[10px] font-extrabold inline-flex items-center justify-center">
              {pendingCount}
            </span>
          )}
        </span>
        {!collapsed && <span className="truncate">{item.label}</span>}
        {!collapsed && item.id === 'queue' && pendingCount > 0 && (
          <span className="ml-auto text-xs font-semibold tabular-nums">{pendingCount}</span>
        )}
      </Control>
    );
  });

  const renderMobileItems = (masked) => NAV_ITEMS.map((item) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    const Control = masked ? 'span' : 'button';
    return (
      <Control
        key={item.id}
        type={masked ? undefined : 'button'}
        onClick={masked ? undefined : () => onSelectTab(item.id)}
        aria-current={isActive ? 'page' : undefined}
        aria-label={item.mobileLabel && item.label} // only where the visible text is shortened: a label would hide the badge
        className="floating-nav-btn"
      >
        <span className="relative inline-flex items-center justify-center">
          <Icon className="w-5 h-5" />
          {item.id === 'queue' && pendingCount > 0 && (
            <span
              className="absolute -top-2 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#C42424] text-white text-[9px] font-extrabold inline-flex items-center justify-center"
            >
              {pendingCount}<span className="sr-only"> menunggu, </span>
            </span>
          )}
        </span>
        <span className="truncate max-w-full">{item.mobileLabel || item.label}</span>
      </Control>
    );
  });

  return (
    <div className={portalMode === 'admin' ? 'app-layout admin-ui' : 'app-layout'}>
      {/* Desktop persistent left rail (R-24, R-39, antislop-ui Scaffold Sidebar rules) */}
      {portalMode === 'admin' && (
        <aside
          className="desktop-rail"
          style={{ width: collapsed ? 84 : 240 }}
          aria-label="Navigasi utama desktop"
        >
          <div
            className={`flex ${collapsed ? 'flex-col items-center gap-3' : 'items-center justify-between gap-2'} px-1`}
          >
            <div className={collapsed ? 'w-10 overflow-hidden' : 'min-w-0'}>
              <img
                src={namirimsLogo}
                alt="Namirims Catering"
                width={1120}
                height={312}
                className={`h-auto max-w-none select-none ${collapsed ? 'w-[180px] -ml-[9px]' : 'w-[112%] -ml-[7%]'}`}
              />
            </div>
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Buka sidebar navigasi' : 'Ringkas sidebar navigasi'}
              className="w-11 h-11 rounded-xl text-[#D7E0EC] hover:bg-white/10 inline-flex items-center justify-center shrink-0"
            >
              <IconSidebarToggle className="w-5 h-5" />
            </button>
          </div>

          <nav className="rail-menu mt-3 flex-1 flex flex-col gap-1.5" aria-label="Menu Admin">
            {renderRailItems(false)}
            {activeIndex >= 0 && (
              <div className="rail-bubble" aria-hidden="true"
                style={{ '--position': activeIndex / (NAV_ITEMS.length - 1) }}>
                <div className="rail-ink flex flex-col gap-1.5">{renderRailItems(true)}</div>
              </div>
            )}
          </nav>

          {isPreviewMode && <div className="pt-4 border-t border-transparent">
            <button
              type="button"
              onClick={onTogglePortalMode}
              className="w-full min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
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
      {portalMode === 'admin' && (
        <div className="floating-nav-wrap">
          <nav className="floating-nav" aria-label="Navigasi utama">
            {renderMobileItems(false)}
            {activeIndex >= 0 && (
              <span className="floating-nav-bubble" aria-hidden="true"
                style={{ '--position': activeIndex / (NAV_ITEMS.length - 1) }}>
                {renderMobileItems(true)}
              </span>
            )}
          </nav>
        </div>
      )}
    </div>
  );
}
