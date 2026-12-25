import React, { useRef, useState } from 'react';
import namirimsLogo from '../assets/namirims-emas.png';
import {
  IconNavHome,
  IconNavQueue,
  IconNavManifest,
  IconNavCustomers,
  IconNavSettings,
  IconUser,
  IconSidebarToggle,
} from './Icons.jsx';

const NAV_ITEMS = [
  { id: 'home', label: 'Beranda', icon: IconNavHome },
  { id: 'queue', label: 'Antrean', icon: IconNavQueue },
  { id: 'manifest', label: 'Daftar Masak', mobileLabel: 'Masak', icon: IconNavManifest },
  { id: 'customers', label: 'Pelanggan', icon: IconNavCustomers },
  { id: 'settings', label: 'Konfigurasi', icon: IconNavSettings },
];

function hasHorizontalScrollAncestor(el, boundary) {
  let node = el;
  while (node && node !== boundary && node !== document.body) {
    if (node.scrollWidth > node.clientWidth + 2) {
      const ox = window.getComputedStyle(node).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    node = node.parentElement;
  }
  return false;
}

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
  const [scrubIndex, setScrubIndex] = useState(null);
  const navRef = useRef(null);
  const navDragRef = useRef(null);
  const suppressNavClickRef = useRef(false);
  const mainSwipeRef = useRef(null);
  const activeIndex = NAV_ITEMS.findIndex((item) => item.id === activeTab);
  const displayIndex = scrubIndex !== null ? scrubIndex : activeIndex;

  function indexFromClientX(clientX) {
    const rect = navRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return activeIndex;
    const ratio = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(NAV_ITEMS.length - 1, Math.floor(ratio * NAV_ITEMS.length)));
  }

  function handleNavPointerDown(e) {
    if (!e.isPrimary || e.button !== 0 || portalMode !== 'admin') return;
    suppressNavClickRef.current = false;
    navDragRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      moved: false,
      index: activeIndex >= 0 ? activeIndex : 0,
    };
  }

  function handleNavPointerMove(e) {
    const drag = navDragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.startX) < 8) return;
      drag.moved = true;
      navRef.current?.setPointerCapture?.(e.pointerId);
    }
    const next = indexFromClientX(e.clientX);
    if (next !== drag.index) {
      drag.index = next;
      setScrubIndex(next);
    }
  }

  function handleNavPointerEnd(e) {
    const drag = navDragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    navDragRef.current = null;
    if (drag.moved) {
      suppressNavClickRef.current = true;
      window.setTimeout(() => { suppressNavClickRef.current = false; }, 0);
      const target = NAV_ITEMS[drag.index];
      setScrubIndex(null);
      if (target && target.id !== activeTab) onSelectTab(target.id);
    } else {
      setScrubIndex(null);
    }
  }

  function handleNavKeyDown(e, orientation) {
    const buttons = Array.from(e.currentTarget.querySelectorAll('button[data-nav-tab]'));
    const idx = buttons.indexOf(document.activeElement);
    if (idx < 0) return;
    const prevKey = orientation === 'horizontal' ? 'ArrowLeft' : 'ArrowUp';
    const nextKey = orientation === 'horizontal' ? 'ArrowRight' : 'ArrowDown';
    let target = -1;
    if (e.key === prevKey) target = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === nextKey) target = (idx + 1) % buttons.length;
    else if (e.key === 'Home') target = 0;
    else if (e.key === 'End') target = buttons.length - 1;
    if (target >= 0) {
      e.preventDefault();
      buttons[target].focus();
    }
  }

  function handleMainTouchStart(e) {
    if (portalMode !== 'admin' || activeIndex < 0 || e.touches.length !== 1) return;
    if (!window.matchMedia('(max-width: 1023px)').matches) return;
    if (document.querySelector('dialog[open]')) return;
    // Stay off viewport edges so iOS Safari / Android OS edge-swipe back stays native.
    const t = e.touches[0];
    if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
    // Skip swipe inside draft detail or interactive controls / horizontal scrollers.
    if (window.location.search.includes('draft=')) return;
    if (e.target.closest('input, textarea, select, [role="slider"], .recharts-wrapper, [data-no-swipe]')) return;
    if (hasHorizontalScrollAncestor(e.target, e.currentTarget)) return;
    mainSwipeRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), locked: null };
  }

  function handleMainTouchMove(e) {
    const s = mainSwipeRef.current;
    if (!s || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (!s.locked) {
      if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) {
        mainSwipeRef.current = null;
      } else if (Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        s.locked = 'x';
      }
    }
  }

  function handleMainTouchEnd(e) {
    const s = mainSwipeRef.current;
    mainSwipeRef.current = null;
    if (!s || s.locked !== 'x' || !e.changedTouches.length) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    const dt = Math.max(1, Date.now() - s.time);
    const velocity = Math.abs(dx) / dt;
    if (Math.abs(dx) < 64 && !(Math.abs(dx) >= 40 && velocity > 0.35)) return;
    const nextIndex = dx < 0 ? activeIndex + 1 : activeIndex - 1;
    if (nextIndex >= 0 && nextIndex < NAV_ITEMS.length) {
      onSelectTab(NAV_ITEMS[nextIndex].id);
    }
  }

  const renderRailItems = (masked) => NAV_ITEMS.map((item) => {
    const Control = masked ? 'span' : 'button';
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    return (
      <Control
        key={item.id}
        type={masked ? undefined : 'button'}
        data-nav-tab={masked ? undefined : item.id}
        onClick={masked ? undefined : () => onSelectTab(item.id)}
        aria-current={isActive ? 'page' : undefined}
        aria-label={!collapsed ? undefined : item.id === 'queue' && pendingCount > 0 ? `${pendingCount} menunggu, ${item.label}` : item.label}
        title={collapsed ? item.label : undefined}
        className={`rail-nav-btn ${collapsed ? 'justify-center px-0' : ''}`}
      >
        <span className="relative inline-flex items-center justify-center shrink-0">
          <Icon className="w-[22px] h-[22px]" />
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

  const renderMobileItems = (masked) => NAV_ITEMS.map((item, idx) => {
    const Icon = item.icon;
    const isActive = displayIndex === idx;
    const Control = masked ? 'span' : 'button';
    return (
      <Control
        key={item.id}
        type={masked ? undefined : 'button'}
        data-nav-tab={masked ? undefined : item.id}
        onClick={masked ? undefined : (e) => {
          if (suppressNavClickRef.current) {
            e.preventDefault();
            suppressNavClickRef.current = false;
            return;
          }
          onSelectTab(item.id);
        }}
        aria-current={activeTab === item.id ? 'page' : undefined}
        data-active={isActive ? 'true' : undefined}
        aria-label={item.mobileLabel && item.label} // only where the visible text is shortened: a label would hide the badge
        className="floating-nav-btn"
      >
        <span className="relative inline-flex items-center justify-center">
          <Icon className="w-[22px] h-[22px]" />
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

          <nav
            className="rail-menu mt-3 flex-1 flex flex-col gap-1.5"
            aria-label="Menu Admin"
            onKeyDown={(e) => handleNavKeyDown(e, 'vertical')}
          >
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

      <main
        className="app-main"
        id="main-content"
        onTouchStart={handleMainTouchStart}
        onTouchMove={handleMainTouchMove}
        onTouchEnd={handleMainTouchEnd}
        onTouchCancel={() => { mainSwipeRef.current = null; }}
      >
        {children}
      </main>

      {/* Mobile & Tablet Floating Dark Capsule Bottom Nav (5 primary tabs) */}
      {portalMode === 'admin' && (
        <div className="floating-nav-wrap">
          <nav
            ref={navRef}
            className="floating-nav"
            aria-label="Navigasi utama"
            onPointerDown={handleNavPointerDown}
            onPointerMove={handleNavPointerMove}
            onPointerUp={handleNavPointerEnd}
            onPointerCancel={handleNavPointerEnd}
            onLostPointerCapture={() => { navDragRef.current = null; setScrubIndex(null); }}
            onKeyDown={(e) => handleNavKeyDown(e, 'horizontal')}
          >
            {renderMobileItems(false)}
            {displayIndex >= 0 && (
              <span className="floating-nav-bubble" aria-hidden="true"
                style={{ '--position': displayIndex / (NAV_ITEMS.length - 1) }}>
                {renderMobileItems(true)}
              </span>
            )}
          </nav>
        </div>
      )}
    </div>
  );
}
