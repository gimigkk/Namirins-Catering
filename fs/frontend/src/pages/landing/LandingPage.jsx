import React, { useEffect, useMemo, useRef, useState } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import namirimsLogo from '../../assets/namirims-logo.png';
import {
  ALL_FOOD_BY_ID,
  HERO_CENTER_FOOD,
  HERO_FOOD_SLOTS,
} from '../../lib/foodAssets.js';
import {
  DELIVERY_CLUSTERS,
  LANDING_ALLERGENS,
  LANDING_FAQS,
  LANDING_PACKAGES,
  MENU_SHOWCASE_ITEMS,
  SKIP_FEATURE_TABS,
} from '../../data/landingData.js';
import { IconClose, IconPlus, IconWhatsApp } from '../../components/Icons.jsx';
import { DottedOffsetButton } from '../../components/DottedOffsetButton.jsx';
import { LabelSlideButton } from '../../components/LabelSlideButton.jsx';
import { LiquidCursor } from '../../components/LiquidCursor.jsx';
import { ClickEffects } from '../../components/ClickEffects.jsx';
import '../../styles/landing.css';

// Per-block reveal observer: observes a stationary outer wrapper so each heading, card grid, photo row,
// dark stage, FAQ list, and locator card animates RIGHT as it enters the viewport (never off-screen early),
// and resets cleanly once completely outside the viewport so scrolling both down and up replays smoothly.
function RevealBlock({ children, className = '', threshold = 0.12 }) {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (
            entry.isIntersecting &&
            (entry.intersectionRatio >= threshold || entry.intersectionRect.height >= 90)
          ) {
            setInView(true);
          } else if (!entry.isIntersecting && entry.intersectionRatio === 0) {
            setInView(false);
          }
        }
      },
      { threshold: [0, threshold, 0.25] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);

  return (
    <div ref={ref} className={`lp-reveal ${inView ? 'lp-in-view' : ''} ${className}`.trim()}>
      {children}
    </div>
  );
}

// Floating Hero food cutout (supports transparent PNG cutouts with crisp warm shadow on white canvas)
function DieCutSticker({ slot }) {
  if (slot.isTransparentCutout && slot.src) {
    return (
      <figure className="m-0 flex items-center justify-center">
        <img
          src={slot.src}
          alt={`${slot.dishTitle}, ${slot.caption}`}
          width={210}
          height={230}
          fetchPriority="high"
          className="w-full max-h-[225px] object-contain block drop-shadow-[0_18px_22px_rgba(36,9,5,0.22)] drop-shadow-[0_4px_8px_rgba(36,9,5,0.12)]"
        />
      </figure>
    );
  }

  return (
    <figure className="m-0">
      <div
        className={`${slot.cutClass || 'lp-cut-notched'} relative w-full aspect-[4/4.3] overflow-hidden bg-[#FFF4D2]`}
      >
        {slot.src ? (
          <img
            src={slot.src}
            alt={`${slot.dishTitle}, ${slot.caption}`}
            width={224}
            height={240}
            fetchPriority="high"
            className="w-full h-full object-cover block"
          />
        ) : (
          <div className="p-3.5 text-center space-y-1 border-2 border-dashed border-[#E8D6B5] w-full h-full flex flex-col items-center justify-center">
            <span className="lp-ui-caps text-xs text-[#240905]">{slot.dishTitle}</span>
          </div>
        )}
      </div>
    </figure>
  );
}

// Morphing Deep Espresso & Yellow Geometric Stamp popping sharply on the Red Skip Stage
function FeatureStampGraphic({ type }) {
  return (
    <div className="w-full max-w-[248px] mx-auto bg-[#2B0602] border-2 border-[#FCE130] rounded-[22px] p-5 text-[#FCE130]">
      {type === 'clock' && (
        <div className="space-y-3 text-center py-1">
          <p className="lp-ui-caps text-[11px] tracking-widest text-white">BATAS WAKTU WIB</p>
          <div className="rounded-xl bg-[#1C0301] p-3">
            <p className="text-[11px] font-semibold text-[#FFE896] uppercase tracking-wide">Makan Siang</p>
            <p className="lp-display text-4xl text-[#FCE130] mt-1 tabular-nums">08:30</p>
          </div>
          <div className="rounded-xl bg-[#1C0301] p-3">
            <p className="text-[11px] font-semibold text-[#FFE896] uppercase tracking-wide">Makan Malam</p>
            <p className="lp-display text-4xl text-[#FCE130] mt-1 tabular-nums">15:00</p>
          </div>
        </div>
      )}

      {type === 'rollover' && (
        <div className="grid grid-cols-3 gap-2 py-2" aria-hidden="true">
          {['SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB', 'SKIP', '→', '+1'].map((cell, idx) => (
            <div
              key={cell}
              className={`aspect-square rounded-lg flex items-center justify-center lp-ui-caps text-xs ${
                idx >= 6
                  ? 'bg-[#FCE130] text-[#240905] font-bold'
                  : 'bg-[#1C0301] text-[#FCE130]'
              }`}
            >
              {cell}
            </div>
          ))}
        </div>
      )}

      {type === 'channels' && (
        <div className="space-y-2.5 py-2 text-center">
          <div className="rounded-xl bg-[#1C0301] p-3 text-left">
            <p className="text-[10px] font-semibold uppercase text-[#FFE896]">Pintu 1 / Web</p>
            <p className="lp-ui-caps text-sm text-[#FCE130] mt-1">/ORDER KALENDER</p>
          </div>
          <p className="lp-ui-caps text-[11px] text-white">SINKRON REAL-TIME</p>
          <div className="rounded-xl bg-[#FCE130] text-[#240905] p-3 text-left">
            <p className="text-[10px] font-bold uppercase">Pintu 2 / WhatsApp</p>
            <p className="text-xs font-bold mt-0.5">&ldquo;Min besok siang skip ya&rdquo;</p>
          </div>
        </div>
      )}

      {type === 'allergens' && (
        <div className="grid grid-cols-3 gap-1.5 py-1">
          {LANDING_ALLERGENS.map((alg) => (
            <span
              key={alg}
              className="rounded-lg bg-[#1C0301] text-[#FCE130] text-[10px] font-bold uppercase py-2.5 px-1 text-center leading-tight"
            >
              {alg}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// Stylized Dramaga IPB Campus Cluster Map SVG anchored cleanly under the Yellow Locator Card
function DramagaClusterMapSvg() {
  return (
    <svg
      viewBox="0 0 800 230"
      width={800}
      height={230}
      className="w-full h-[195px] sm:h-[230px] object-cover block"
      role="img"
      aria-label="Peta skematik tiga klaster pengantaran Namirims di Dramaga: Asrama IPB, Asrama Cifor, dan Kost Dramaga"
    >
      <rect width="800" height="230" fill="#2B0602" />
      <g stroke="#6C1D11" strokeWidth="3" fill="none">
        <path d="M0 155 Q 220 120, 420 140 T 800 95" strokeWidth="6" stroke="#802315" />
        <path d="M120 0 L 185 230" />
        <path d="M360 0 L 395 230" />
        <path d="M600 0 L 555 230" />
        <path d="M0 70 Q 380 40, 800 185" />
      </g>
      <g className="lp-pin-pop" style={{ transitionDelay: '460ms' }}>
        <g transform="translate(175, 115)">
          <circle r="18" fill="#FCE130" />
          <circle r="7" fill="#2B0602" />
          <rect x="-54" y="24" width="108" height="26" rx="13" fill="#1C0301" />
          <text x="0" y="41" textAnchor="middle" fill="#FCE130" fontSize="12" fontWeight="700">
            ASRAMA IPB
          </text>
        </g>
      </g>
      <g className="lp-pin-pop" style={{ transitionDelay: '580ms' }}>
        <g transform="translate(405, 132)">
          <circle r="18" fill="#C81D08" stroke="#FCE130" strokeWidth="3" />
          <circle r="6" fill="#FFFFFF" />
          <rect x="-64" y="24" width="128" height="26" rx="13" fill="#1C0301" />
          <text x="0" y="41" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700">
            KOST DRAMAGA
          </text>
        </g>
      </g>
      <g className="lp-pin-pop" style={{ transitionDelay: '700ms' }}>
        <g transform="translate(625, 102)">
          <circle r="18" fill="#FCE130" />
          <circle r="7" fill="#2B0602" />
          <rect x="-62" y="24" width="124" height="26" rx="13" fill="#1C0301" />
          <text x="0" y="41" textAnchor="middle" fill="#FCE130" fontSize="12" fontWeight="700">
            ASRAMA CIFOR
          </text>
        </g>
      </g>
    </svg>
  );
}

export function LandingPage({ onNavigate }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [pkgCategory, setPkgCategory] = useState('all'); // 'all' | 'siang' | 'lengkap'
  const [activeCarouselIdx, setActiveCarouselIdx] = useState(0);
  const [menuFilter, setMenuFilter] = useState('favorit'); // 'favorit' | 'bento' | 'ricebowl'
  const [activeSkipTab, setActiveSkipTab] = useState(SKIP_FEATURE_TABS[0].id);
  const [openFaqs, setOpenFaqs] = useState(() => new Set());
  const [reducedMotion, setReducedMotion] = useState(false);

  const rootRef = useRef(null);
  const heroTrackRef = useRef(null);
  const lenisRef = useRef(null);
  const targetMouseRef = useRef({ x: 0, y: 0 });
  const currentMouseRef = useRef({ x: 0, y: 0 });
  const parallaxItemsRef = useRef([]);
  const menuTriggerRef = useRef(null);
  const drawerPanelRef = useRef(null);
  const carouselRef = useRef(null);

  const visiblePackages = useMemo(() => {
    if (pkgCategory === 'all') return LANDING_PACKAGES;
    return LANDING_PACKAGES.filter((p) => p.category === pkgCategory);
  }, [pkgCategory]);

  const visibleDishes = useMemo(
    () => MENU_SHOWCASE_ITEMS.filter((item) => item.filter.includes(menuFilter)),
    [menuFilter],
  );

  const currentSkipFeature = useMemo(
    () => SKIP_FEATURE_TABS.find((t) => t.id === activeSkipTab) || SKIP_FEATURE_TABS[0],
    [activeSkipTab],
  );

  // Sync OS prefers-reduced-motion preference
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  // Collect [data-parallax-speed] nodes whenever the filtered menu gallery remounts
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    parallaxItemsRef.current = Array.from(root.querySelectorAll('[data-parallax-speed]')).map(
      (el) => ({
        el,
        speed: Number.parseFloat(el.dataset.parallaxSpeed || '0') || 0,
        lastPy: null,
      }),
    );
  }, [menuFilter]);

  // Scoped Lenis smooth scroll + single GPU rAF loop updating CSS custom properties (0 React re-renders)
  useEffect(() => {
    const track = heroTrackRef.current;
    if (reducedMotion) {
      if (track) {
        track.style.setProperty('--hero-p', '0');
        track.style.setProperty('--mx', '0');
        track.style.setProperty('--my', '0');
        track.dataset.heroExited = 'false';
      }
      for (const item of parallaxItemsRef.current) {
        item.el.style.setProperty('--py', '0px');
        item.lastPy = 0;
      }
      return undefined;
    }

    const lenis = new Lenis({
      lerp: 0.09,
      wheelMultiplier: 0.95,
      smoothWheel: true,
      syncTouch: false,
    });
    lenisRef.current = lenis;

    let rafId = 0;
    let lastHeroP = -1;
    let lastMx = 999;
    let lastMy = 999;
    let lastExited = '';

    function tick(time) {
      lenis.raf(time);

      const isDesktop = window.innerWidth >= 1024;
      const trackEl = heroTrackRef.current;

      if (trackEl) {
        if (!isDesktop) {
          if (lastHeroP !== 0) {
            trackEl.style.setProperty('--hero-p', '0');
            lastHeroP = 0;
          }
          if (lastMx !== 0 || lastMy !== 0) {
            trackEl.style.setProperty('--mx', '0');
            trackEl.style.setProperty('--my', '0');
            lastMx = 0;
            lastMy = 0;
          }
          if (lastExited !== 'false') {
            trackEl.dataset.heroExited = 'false';
            lastExited = 'false';
          }
        } else {
          const rect = trackEl.getBoundingClientRect();
          const scrollable = Math.max(1, rect.height - window.innerHeight);
          const raw = Math.max(0, Math.min(1, -rect.top / scrollable));
          const easedP = raw * raw * (3 - 2 * raw);

          if (Math.abs(easedP - lastHeroP) > 0.0004) {
            trackEl.style.setProperty('--hero-p', easedP.toFixed(4));
            lastHeroP = easedP;
          }

          const exited = easedP > 0.85 ? 'true' : 'false';
          if (exited !== lastExited) {
            trackEl.dataset.heroExited = exited;
            lastExited = exited;
          }

          const tgt = targetMouseRef.current;
          const cur = currentMouseRef.current;
          cur.x += (tgt.x - cur.x) * 0.12;
          cur.y += (tgt.y - cur.y) * 0.12;
          if (Math.abs(cur.x - lastMx) > 0.0004) {
            trackEl.style.setProperty('--mx', cur.x.toFixed(4));
            lastMx = cur.x;
          }
          if (Math.abs(cur.y - lastMy) > 0.0004) {
            trackEl.style.setProperty('--my', cur.y.toFixed(4));
            lastMy = cur.y;
          }
        }
      }

      const vh = window.innerHeight;
      for (const item of parallaxItemsRef.current) {
        if (!isDesktop) {
          if (item.lastPy !== 0) {
            item.el.style.setProperty('--py', '0px');
            item.lastPy = 0;
          }
          continue;
        }
        const rect = item.el.getBoundingClientRect();
        if (rect.bottom < -120 || rect.top > vh + 120) continue;
        const centerOffset = rect.top + rect.height * 0.5 - vh * 0.5;
        const norm = Math.max(-1, Math.min(1, centerOffset / (vh * 0.65)));
        const py = norm * item.speed;
        if (item.lastPy === null || Math.abs(py - item.lastPy) > 0.1) {
          item.el.style.setProperty('--py', `${py.toFixed(2)}px`);
          item.lastPy = py;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    }

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [reducedMotion]);

  // Mobile Drawer Escape, focus management & Lenis scroll lock
  useEffect(() => {
    if (!menuOpen) {
      lenisRef.current?.start();
      return undefined;
    }
    lenisRef.current?.stop();
    drawerPanelRef.current?.focus();
    const triggerEl = menuTriggerRef.current;
    function onKey(e) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      lenisRef.current?.start();
      triggerEl?.focus();
    };
  }, [menuOpen]);

  function handleAnchorClick(e, selector) {
    if (!selector || !selector.startsWith('#')) return;
    const target = document.querySelector(selector);
    if (!target) return;
    e.preventDefault();
    setMenuOpen(false);
    if (lenisRef.current && !reducedMotion) {
      lenisRef.current.start();
      lenisRef.current.scrollTo(target, { offset: -78, duration: 1.15 });
    } else {
      target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    window.history.replaceState(null, '', selector);
  }

  function handleRouteClick(e, targetUrl) {
    e.preventDefault();
    setMenuOpen(false);
    if (targetUrl === '/' && window.location.pathname === '/') {
      if (lenisRef.current && !reducedMotion) {
        lenisRef.current.start();
        lenisRef.current.scrollTo(0, { duration: 1.05 });
      } else {
        window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      }
      if (window.location.hash) {
        window.history.replaceState(null, '', '/');
      }
      return;
    }
    onNavigate(targetUrl);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function stepCarousel(direction) {
    const count = visiblePackages.length;
    if (count <= 1) return;
    const nextIdx = (activeCarouselIdx + direction + count) % count;
    setActiveCarouselIdx(nextIdx);
    const el = carouselRef.current;
    if (el) {
      const cardWidth = el.firstElementChild?.getBoundingClientRect().width || 320;
      el.scrollTo({ left: nextIdx * (cardWidth + 20), behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  }

  function toggleFaq(id) {
    setOpenFaqs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const rawWaPhone = String(import.meta.env.VITE_NAMIRIMS_WA_PHONE || '').replace(/\D/g, '');
  const waHref = rawWaPhone
    ? `https://wa.me/${rawWaPhone}?text=${encodeURIComponent('Halo Admin Namirims, saya ingin tanya paket katering harian.')}`
    : null;

  return (
    <div ref={rootRef} className="lp-root">
      <LiquidCursor reducedMotion={reducedMotion} />
      <ClickEffects reducedMotion={reducedMotion} />
      <a
        href="#landing-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-[#FCE130] focus:text-[#2B0602] focus:font-extrabold"
      >
        Langsung ke konten utama
      </a>

      {/* STICKY RED FLOATING NAVBAR */}
      <header className="lp-nav-wrap lp-dark-focus">
        <nav className="lp-nav-bar" aria-label="Navigasi utama Namirims">
          <a
            href="/"
            onClick={(e) => handleRouteClick(e, '/')}
            className="inline-flex items-center gap-2 no-underline text-white min-h-[42px] min-w-0 pr-1 sm:pr-2 rounded-xl"
          >
            <img
              src={namirimsLogo}
              alt="Logo Namirims Catering"
              width={34}
              height={34}
              fetchPriority="high"
              className="w-[32px] h-[32px] sm:w-[34px] sm:h-[34px] object-contain shrink-0 select-none"
            />
            <span className="lp-display text-[1.45rem] sm:text-[1.65rem] tracking-tight text-white truncate">Namirims</span>
          </a>

          <div className="hidden lg:flex items-center gap-1">
            <a href="#paket" onClick={(e) => handleAnchorClick(e, '#paket')} className="lp-nav-link">
              Paket <span aria-hidden="true" className="text-xs opacity-80">▾</span>
            </a>
            <a href="#menu" onClick={(e) => handleAnchorClick(e, '#menu')} className="lp-nav-link">
              Menu <span aria-hidden="true" className="text-xs opacity-80">▾</span>
            </a>
            <a href="#cara-skip" onClick={(e) => handleAnchorClick(e, '#cara-skip')} className="lp-nav-link">
              Aturan Skip <span aria-hidden="true" className="text-xs opacity-80">▾</span>
            </a>
            <a href="#area" onClick={(e) => handleAnchorClick(e, '#area')} className="lp-nav-link">
              Area Antar
            </a>
            <a href="#faq" onClick={(e) => handleAnchorClick(e, '#faq')} className="lp-nav-link">
              FAQ
            </a>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="hidden sm:inline-flex">
              <LabelSlideButton
                variant="dark-nav"
                size="sm"
                href="/admin"
                onClick={(e) => handleRouteClick(e, '/admin')}
              >
                Portal Dapur
              </LabelSlideButton>
            </span>
            <a
              href="/order"
              onClick={(e) => handleRouteClick(e, '/order')}
              className="inline-flex items-center justify-center min-h-[40px] px-4 rounded-[12px] bg-[#FCE130] hover:bg-[#EFD214] text-[#240905] lp-ui-caps font-bold text-xs no-underline transition-colors"
            >
              Pesan
            </a>
            <button
              ref={menuTriggerRef}
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-expanded={menuOpen}
              aria-controls="mobile-landing-menu"
              className="lg:hidden inline-flex items-center justify-center min-h-[40px] px-3 rounded-[12px] bg-[#240905] text-white lp-ui-caps text-xs"
            >
              Menu
            </button>
          </div>
        </nav>
      </header>

      <main id="landing-main">
        {/* SECTION 1: PINNED SCROLL-SCRUBBED HERO (00:00-00:02 Refero Exit Choreography) */}
        <div ref={heroTrackRef} className="lp-hero-track" data-hero-exited="false">
          <section
            className="lp-hero"
            aria-labelledby="hero-heading"
            onMouseMove={(e) => {
              if (reducedMotion || window.innerWidth < 1024) return;
              const rect = e.currentTarget.getBoundingClientRect();
              targetMouseRef.current.x = (e.clientX - rect.left) / rect.width - 0.5;
              targetMouseRef.current.y = (e.clientY - rect.top) / rect.height - 0.5;
            }}
            onMouseLeave={() => {
              targetMouseRef.current.x = 0;
              targetMouseRef.current.y = 0;
            }}
          >
            {/* Desktop 4 Food Cutouts: fly OUTWARD sideways (left pair -> left, right pair -> right) & fade on scroll */}
            <div className="lp-desktop-stickers">
              {HERO_FOOD_SLOTS.map((slot, index) => {
                const isLeft = index === 0 || index === 2;
                const dirX = isLeft ? -1 : 1;
                const dirY = index < 2 ? -1 : 1;
                const depth = index % 2 === 0 ? 22 : -18;

                return (
                  <div
                    key={slot.id}
                    className={`lp-sticker-item ${slot.positionClass} group`}
                    style={{
                      '--dir-x': dirX,
                      '--dir-y': dirY,
                      '--depth': depth,
                    }}
                  >
                    <div
                      className="lp-sticker-inner"
                      style={{ animationDelay: `${110 + index * 95}ms` }}
                    >
                      <div className={`lp-sticker-float lp-float-${index}`}>
                        <DieCutSticker slot={slot} />
                        <span className="pointer-events-none absolute inset-x-2 bottom-2.5 flex justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200">
                          <span className="px-2.5 py-1 rounded-[10px] bg-[#240905] text-[#FCE130] lp-ui-caps text-[10px] font-bold leading-tight text-center shadow-md">
                            {slot.dishTitle}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="relative z-10 w-full max-w-[820px] mx-auto text-center">
              {/* Top eyebrow + Makan Beres rise UP */}
              <div className="lp-hero-exit-up" style={{ '--up-mult': 1 }}>
                <p className="lp-ui-caps text-xs sm:text-sm text-[#5C3A2E] tracking-widest">
                  Namirims Catering · IPB Dramaga
                </p>

                <div className="mt-2.5">
                  <span className="lp-eyebrow px-3.5 py-1.5 rounded-full bg-[#FFF4D2] border border-[#E8D6B5]">
                    Katering Harian Mahasiswa
                  </span>
                </div>
              </div>

              <h1 id="hero-heading" className="mt-3 relative">
                <span className="lp-mask-wrap lp-hero-exit-up" style={{ '--up-mult': 1 }}>
                  <span className="lp-hero-title lp-hero-line-1 inline-block">Makan Beres</span>
                </span>

                {/* Center Namirims Logo drops DOWN & fades out */}
                <span className="relative z-20 -my-2 sm:-my-3 inline-flex items-center justify-center lp-hero-exit-logo">
                  <span className="lp-hero-center-pop inline-flex">
                    {HERO_CENTER_FOOD ? (
                      <img
                        src={HERO_CENTER_FOOD}
                        alt="Hidangan katering harian Namirims"
                        width={136}
                        height={136}
                        fetchPriority="high"
                        className="w-[84px] sm:w-[116px] h-auto object-contain drop-shadow-[0_8px_16px_rgba(36,9,5,0.14)]"
                      />
                    ) : (
                      <img
                        src={namirimsLogo}
                        alt=""
                        width={96}
                        height={96}
                        fetchPriority="high"
                        className="w-[74px] sm:w-[96px] h-[74px] sm:h-[96px] object-contain drop-shadow-[0_8px_16px_rgba(36,9,5,0.14)]"
                      />
                    )}
                  </span>
                </span>

                <span className="lp-mask-wrap lp-hero-exit-up" style={{ '--up-mult': 1.12 }}>
                  <span className="lp-hero-subline lp-hero-line-2 inline-block">Anti Ribet</span>
                </span>
              </h1>

              <div
                className="mt-6 lp-hero-exit-up lp-hero-interactive"
                style={{ '--up-mult': 1.22 }}
              >
                <div className="flex flex-wrap items-center justify-center gap-3 lp-hero-cta-pop">
                  <DottedOffsetButton
                    variant="yellow"
                    offset={6}
                    href="#paket"
                    onClick={(e) => handleAnchorClick(e, '#paket')}
                    faceClassName="!px-6"
                  >
                    Lihat Paket
                  </DottedOffsetButton>
                  <LabelSlideButton
                    variant="red"
                    href="/order"
                    onClick={(e) => handleRouteClick(e, '/order')}
                  >
                    Kelola Skip
                  </LabelSlideButton>
                </div>
              </div>

              {/* Mobile & Tablet Infinite Auto-Scrolling Photo Slider (< 1024px) */}
              <div className="mt-9 text-left lg:hidden">
                <p className="lp-ui-caps text-[11px] text-[#5C3A2E] tracking-widest mb-2.5 px-1 text-center">
                  Menu Asli Dapur Namirims
                </p>
                <div className="lp-marquee-viewport" aria-label="Galeri menu harian dapur Namirims">
                  <div className="lp-marquee-track">
                    {[0, 1].map((dupIdx) => (
                      <div
                        key={dupIdx}
                        className="lp-marquee-group"
                        aria-hidden={dupIdx === 1 ? 'true' : undefined}
                      >
                        {Object.values(ALL_FOOD_BY_ID).map((item) => (
                          <figure key={`${dupIdx}-${item.id}`} className="lp-marquee-card m-0">
                            {item.src && (
                              <img
                                src={item.src}
                                alt={dupIdx === 0 ? `${item.dishTitle}, ${item.caption}` : ''}
                                width={264}
                                height={220}
                                className="w-full h-full object-cover block"
                              />
                            )}
                            <div className="lp-marquee-scrim" aria-hidden="true" />
                            <figcaption className="absolute inset-x-0 bottom-0 p-3 text-left">
                              <p className="text-[13px] font-bold text-white leading-tight line-clamp-1">
                                {item.dishTitle}
                              </p>
                              <p className="mt-0.5 text-[11px] font-medium text-[#FFE896] leading-snug line-clamp-1">
                                {item.caption}
                              </p>
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* SECTION 2: CATEGORY TABS + STAGGERED WAVY-BACKDROP CAROUSEL (WARM CREAM RISING SHEET) */}
        <section
          id="paket"
          className="lp-band-paket relative z-20 lg:-mt-28 pt-14 lg:pt-16 pb-16 sm:pb-24 px-4 sm:px-6"
          aria-labelledby="paket-heading"
        >
          <div className="max-w-[1240px] mx-auto">
            <RevealBlock className="text-center space-y-5">
              <p className="text-sm sm:text-base text-[#5C3A2E] font-medium lp-stagger" style={{ transitionDelay: '0ms' }}>
                Pilihan Paket Harian Untuk Kuliahmu...
              </p>

              <div
                id="paket-heading"
                className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-8 md:gap-10 lp-stagger"
                style={{ transitionDelay: '110ms' }}
                role="tablist"
                aria-label="Filter kategori paket katering"
              >
                {[
                  { id: 'all', label: 'SEMUA PAKET' },
                  { id: 'siang', label: 'SIANG SAJA' },
                  { id: 'lengkap', label: 'SIANG & MALAM' },
                ].map((tab) => {
                  const active = pkgCategory === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setPkgCategory(tab.id);
                        setActiveCarouselIdx(0);
                      }}
                      className={`min-h-[40px] sm:min-h-[44px] pb-1.5 sm:pb-2 inline-flex items-center lp-ui-caps text-xs sm:text-sm md:text-base border-b-2 transition-colors ${
                        active
                          ? 'text-[#C81D08] border-[#C81D08] font-bold'
                          : 'text-[#5C3A2E] border-transparent hover:text-[#240905]'
                      }`}
                    >
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </RevealBlock>

            {/* Staggered Cascade Product Cards: compact 2-column grid on mobile, 3-column on desktop */}
            <RevealBlock className="mt-7 sm:mt-10 relative flex items-center" threshold={0.14}>
              {visiblePackages.length > 1 && (
                <button
                  type="button"
                  onClick={() => stepCarousel(-1)}
                  aria-label="Paket sebelumnya"
                  className="hidden md:inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#C81D08] hover:bg-[#A91605] text-white font-black text-lg shrink-0 -ml-2 mr-3 z-10"
                >
                  ◂
                </button>
              )}

              <div
                ref={carouselRef}
                key={pkgCategory}
                className="flex-1 grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5 md:gap-6 overflow-visible lp-fade-swap"
              >
                {visiblePackages.map((pkg, idx) => {
                  const slot = ALL_FOOD_BY_ID[pkg.slotId];
                  const isOddLastOnMobile =
                    visiblePackages.length % 2 === 1 && idx === visiblePackages.length - 1;
                  return (
                    <article
                      key={pkg.code}
                      onMouseEnter={() => setActiveCarouselIdx(idx)}
                      style={{ transitionDelay: `${60 + idx * 120}ms` }}
                      className={`lp-stagger lp-product-card snap-start flex flex-col justify-between text-center ${
                        isOddLastOnMobile ? 'col-span-2 max-w-[260px] mx-auto w-full md:col-span-1 md:max-w-none' : ''
                      }`}
                    >
                      {/* Irregular Wavy Warm Butter-Cream Backing + Real Kitchen Photo */}
                      <div className="lp-product-frame p-2.5 sm:p-5 md:p-6 relative">
                        <div className="overflow-hidden rounded-[10px] sm:rounded-[14px] aspect-[4/3.4] sm:aspect-[4/3.6] bg-[#FFF8EB]">
                          {slot?.src ? (
                            <img
                              src={slot.src}
                              alt={pkg.name}
                              width={320}
                              height={288}
                              className="lp-product-photo w-full h-full object-cover block"
                            />
                          ) : (
                            <img
                              src={namirimsLogo}
                              alt={pkg.name}
                              width={120}
                              height={120}
                              className="w-20 h-20 sm:w-28 sm:h-28 mx-auto my-5 sm:my-8 object-contain"
                            />
                          )}
                        </div>
                        <span className="inline-block mt-2 sm:mt-3 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-[8px] sm:rounded-[10px] bg-[#C81D08] text-white lp-ui-caps text-[10px] sm:text-[11px] tabular-nums">
                          {pkg.shortTag}
                        </span>
                      </div>

                      {/* Clean Title, Red Price & Dual CTAs directly on White Canvas */}
                      <div className="pt-2.5 sm:pt-4 px-1 sm:px-2 flex-1 flex flex-col justify-between gap-2.5 sm:gap-4">
                        <div>
                          <h3 className="lp-display text-lg sm:text-[1.6rem] text-[#240905] leading-tight">
                            {pkg.name}
                          </h3>
                          <p className="mt-1 text-sm sm:text-xl font-bold text-[#C81D08] tabular-nums leading-tight">
                            Rp{pkg.priceIdr.toLocaleString('id-ID')}{' '}
                            <span className="block sm:inline text-[10px] sm:text-xs font-medium text-[#5C3A2E]">
                              (Rp{pkg.perMealIdr.toLocaleString('id-ID')}/porsi)
                            </span>
                          </p>
                          <p className="mt-1 sm:mt-1.5 text-[11px] sm:text-xs text-[#5C3A2E] leading-snug sm:leading-relaxed line-clamp-3">
                            {pkg.summary}
                          </p>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-1.5 sm:gap-2 pt-0.5 sm:pt-1">
                          <LabelSlideButton
                            variant="red"
                            size="compact"
                            href={`/order?pkg=${pkg.code}`}
                            onClick={(e) => handleRouteClick(e, `/order?pkg=${pkg.code}`)}
                            className="flex-1"
                          >
                            Pilih Paket
                          </LabelSlideButton>
                          <a
                            href="#cara-skip"
                            onClick={(e) => handleAnchorClick(e, '#cara-skip')}
                            className="lp-btn-ghost !min-h-[36px] sm:!min-h-[44px] !py-1.5 !px-2.5 sm:!px-4 !text-[11px] sm:!text-xs flex-1"
                          >
                            Aturan Skip
                          </a>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {visiblePackages.length > 1 && (
                <button
                  type="button"
                  onClick={() => stepCarousel(1)}
                  aria-label="Paket berikutnya"
                  className="hidden md:inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#C81D08] hover:bg-[#A91605] text-white font-black text-lg shrink-0 ml-3 -mr-2 z-10"
                >
                  ▸
                </button>
              )}
            </RevealBlock>

            {visiblePackages.length > 1 && (
              <div className="mt-6 flex items-center justify-center gap-2" aria-label="Indikator paket">
                {visiblePackages.map((pkg, idx) => (
                  <button
                    key={pkg.code}
                    type="button"
                    aria-label={`Sorot ${pkg.name}`}
                    aria-pressed={activeCarouselIdx === idx}
                    onClick={() => setActiveCarouselIdx(idx)}
                    className={`h-2.5 rounded-full transition-all ${
                      activeCarouselIdx === idx
                        ? 'w-7 bg-[#C81D08]'
                        : 'w-2.5 bg-[#E8D6B5] hover:bg-[#C81D08]/60'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        </section>

        {/* SECTION 3: FILTER PILLS + MASKED GIANT DISPLAY + 40/60 ASYMMETRIC FOOD PHOTOS (00:05-00:08) */}
        <section
          id="menu"
          className="py-16 sm:py-24 px-4 sm:px-6"
          aria-labelledby="menu-heading"
        >
          <div className="max-w-[1200px] mx-auto space-y-12">
            <RevealBlock className="text-center space-y-5">
              <p className="text-sm sm:text-base text-[#5C3A2E] font-medium lp-stagger" style={{ transitionDelay: '0ms' }}>
                Penasaran Lauk Aslinya? Semua Dimasak Pagi dari Dapur Namirims.
              </p>

              {/* 3 Centered 15px Filter Pills */}
              <div
                className="inline-flex flex-wrap items-center justify-center gap-2 lp-stagger"
                style={{ transitionDelay: '90ms' }}
                role="tablist"
                aria-label="Filter galeri menu asli"
              >
                {[
                  { id: 'favorit', label: 'FAVORIT' },
                  { id: 'bento', label: 'BENTO BOX' },
                  { id: 'ricebowl', label: 'RICE BOWL' },
                ].map((pill) => {
                  const active = menuFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMenuFilter(pill.id)}
                      className={`min-h-[42px] px-4 sm:px-5 rounded-[14px] lp-ui-caps text-xs sm:text-[13px] border transition-colors ${
                        active
                          ? 'bg-[#FCE130] text-[#240905] border-[#240905]/15 font-bold'
                          : 'bg-[#FFF8EB] text-[#5C3A2E] border-[#E8D6B5] hover:border-[#C81D08] hover:text-[#C81D08]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>

              {/* Masked Slide-Up Editorial Display Opener */}
              <div className="pt-2">
                <span className="lp-mask-wrap">
                  <span className="lp-mask-line lp-eyebrow" style={{ transitionDelay: '160ms' }}>
                    Masak Segar Setiap Hari
                  </span>
                </span>
                <h2 id="menu-heading" className="lp-mask-wrap mt-1">
                  <span
                    className="lp-mask-line lp-display text-[3.4rem] sm:text-[5.5rem] text-[#C81D08]"
                    style={{ transitionDelay: '240ms' }}
                  >
                    Menu Harian
                  </span>
                </h2>
              </div>
            </RevealBlock>

            {/* Asymmetric Editorial Food Grid: compact 2-column on mobile, 40/60 asymmetric on desktop */}
            <div key={menuFilter} className="lp-fade-swap max-w-[920px] mx-auto space-y-6 md:space-y-10">
              {visibleDishes.reduce((rows, dish, idx) => {
                if (idx % 2 === 0) rows.push(visibleDishes.slice(idx, idx + 2));
                return rows;
              }, []).map((pair, rowIdx) => (
                <RevealBlock
                  key={pair[0].id}
                  threshold={0.12}
                  className="grid grid-cols-2 md:grid-cols-12 gap-3.5 sm:gap-6 lg:gap-9 items-start md:items-center"
                >
                  {pair.map((dish, colIdx) => {
                    const slot = ALL_FOOD_BY_ID[dish.slotId];
                    const isLarge = (rowIdx + colIdx) % 2 === 1;
                    return (
                      <article
                        key={dish.id}
                        style={{ transitionDelay: `${colIdx * 140}ms` }}
                        className={`lp-photo-rise text-center space-y-2 sm:space-y-3.5 flex flex-col justify-between h-full ${
                          isLarge ? 'md:col-span-7 md:mt-4' : 'md:col-span-5'
                        }`}
                      >
                        <div
                          className={`mx-auto w-full overflow-hidden bg-[#FFF4D2] border border-[#E8D6B5] ${
                            isLarge
                              ? 'lp-cut-notched aspect-[4/3.3] md:max-w-[440px]'
                              : 'lp-cut-ticket aspect-[4/3.3] md:aspect-[4/3] md:max-w-[330px]'
                          }`}
                        >
                          {slot?.src && (
                            <div
                              data-parallax-speed={isLarge ? '16' : '-12'}
                              className="lp-parallax-img w-full h-full"
                            >
                              <img
                                src={slot.src}
                                alt={dish.title}
                                width={isLarge ? 440 : 330}
                                height={isLarge ? 363 : 248}
                                className="w-full h-full object-cover block transition-transform duration-500 hover:scale-[1.04]"
                              />
                            </div>
                          )}
                        </div>

                        <div className="space-y-1 sm:space-y-1.5 px-1 sm:px-2 flex-1 flex flex-col justify-between">
                          <div className="space-y-1">
                            <span className="inline-block px-2 sm:px-3 py-0.5 sm:py-1 rounded-[8px] sm:rounded-[10px] bg-[#FFF4D2] text-[#240905] lp-ui-caps text-[10px] sm:text-[11px]">
                              {dish.tag}
                            </span>
                            <h3 className="lp-display text-lg sm:text-2xl md:text-[1.9rem] text-[#240905] leading-[1.02]">
                              {dish.title}
                            </h3>
                            <p className="text-[11px] sm:text-sm text-[#5C3A2E] font-medium leading-snug line-clamp-2">
                              {dish.meta}
                            </p>
                          </div>
                          <div className="pt-1.5">
                            <LabelSlideButton
                              variant="red"
                              size="compact"
                              href={`/order?pkg=${dish.pkgCode}`}
                              onClick={(e) => handleRouteClick(e, `/order?pkg=${dish.pkgCode}`)}
                              className="w-full md:w-auto"
                            >
                              Pesan Paket
                            </LabelSlideButton>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </RevealBlock>
              ))}
            </div>

            <div className="text-center pt-2">
              <LabelSlideButton
                variant="light-outline"
                href="/order"
                onClick={(e) => handleRouteClick(e, '/order')}
              >
                Lihat Semua Paket Di /Order
              </LabelSlideButton>
            </div>
          </div>
        </section>

        {/* SECTION 4: FULL-BLEED DEEP ESPRESSO MISSION BAND + BOLD RED BRAND STAGE */}
        <section
          id="cara-skip"
          className="lp-band-dark lp-dark-focus py-16 sm:py-24 px-4 sm:px-6"
          aria-labelledby="mission-heading"
        >
          <div className="max-w-[1100px] mx-auto space-y-10">
            <RevealBlock className="text-center max-w-[700px] mx-auto space-y-4">
              <span className="lp-mask-wrap">
                <span className="lp-mask-line lp-eyebrow !text-[#FCE130]" style={{ transitionDelay: '0ms' }}>
                  Cara Kerja Namirims
                </span>
              </span>
              <h2 id="mission-heading" className="lp-mask-wrap">
                <span
                  className="lp-mask-line lp-display text-[3.4rem] sm:text-[5.5rem] text-[#FCE130]"
                  style={{ transitionDelay: '110ms' }}
                >
                  Skip Fleksibel
                </span>
              </h2>
              <p
                className="lp-stagger text-sm sm:text-base text-white/90 leading-relaxed"
                style={{ transitionDelay: '210ms' }}
              >
                &ldquo;Kami merancang sistem katering mahasiswa yang jelas dari dapur sampai ke loker asrama.
                Jadwal skip tercatat rapi sebelum cut-off, kuota bergeser otomatis tanpa takut lupa atau hangus.&rdquo;
              </p>
              <p
                className="lp-stagger lp-ui-caps text-xs tracking-widest text-[#FFE896]"
                style={{ transitionDelay: '280ms' }}
              >
                DAPUR PUSAT NAMIRIMS · DRAMAGA BOGOR
              </p>
            </RevealBlock>

            {/* Bold Namirims Red Angled Panel */}
            <RevealBlock threshold={0.14}>
              <div className="lp-mission-stage lp-dark-focus rounded-t-[26px]">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                  {/* Left: 4 Vertical Pill Tabs */}
                  <div
                    className="lg:col-span-3 flex lg:flex-col gap-2 overflow-x-auto lp-no-scrollbar pb-1 lg:pb-0"
                    role="tablist"
                    aria-label="Keunggulan aturan operasional Namirims"
                  >
                    {SKIP_FEATURE_TABS.map((tab, idx) => {
                      const active = activeSkipTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          style={{ transitionDelay: `${60 + idx * 95}ms` }}
                          onClick={() => setActiveSkipTab(tab.id)}
                          className={`lp-stagger-left min-h-[44px] px-4 rounded-[12px] lp-ui-caps text-xs text-left shrink-0 flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-[#FCE130] text-[#240905] font-bold'
                              : 'bg-white/10 text-white hover:bg-[#A91605]'
                          }`}
                        >
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Center: Smooth Cross-Fading Explanation Copy */}
                  <div
                    key={currentSkipFeature.id}
                    className="lg:col-span-5 space-y-4 lp-fade-swap"
                  >
                    <h3 className="text-xl sm:text-2xl font-bold text-white leading-snug">
                      {currentSkipFeature.headline}
                    </h3>
                    <p className="text-sm text-white/95 leading-relaxed">
                      {currentSkipFeature.body}
                    </p>
                    <div className="pt-1">
                      {currentSkipFeature.ctaHref.startsWith('#') ? (
                        <DottedOffsetButton
                          variant="yellow"
                          shadowColor="#2B0602"
                          offset={6}
                          href={currentSkipFeature.ctaHref}
                          onClick={(e) => handleAnchorClick(e, currentSkipFeature.ctaHref)}
                          faceClassName="!text-xs"
                        >
                          {currentSkipFeature.ctaLabel}
                        </DottedOffsetButton>
                      ) : (
                        <LabelSlideButton
                          variant="yellow-on-red"
                          href={currentSkipFeature.ctaHref}
                          onClick={(e) => handleRouteClick(e, currentSkipFeature.ctaHref)}
                        >
                          {currentSkipFeature.ctaLabel}
                        </LabelSlideButton>
                      )}
                    </div>
                  </div>

                  {/* Right: Springy Morphing Deep Espresso Stamp Graphic */}
                  <div
                    className="lg:col-span-4 lp-stamp-pop"
                    style={{ transitionDelay: '220ms' }}
                  >
                    <div key={`${currentSkipFeature.id}-stamp`} className="lp-fade-swap">
                      <FeatureStampGraphic type={currentSkipFeature.stampType} />
                    </div>
                  </div>
                </div>
              </div>
            </RevealBlock>
          </div>
        </section>

        {/* SECTION 5: FEREA-STYLE 2-COLUMN FREQUENTLY ASKED QUESTIONS (WARM CREAM + ALMOND PILLS) */}
        <section
          id="faq"
          className="lp-band-ferea py-16 sm:py-24 px-4 sm:px-6"
          aria-labelledby="faq-heading"
        >
          <div className="max-w-[1120px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left Column: FAQ Pill Badge + Concise Intro + Contact CTA */}
            <RevealBlock className="lg:col-span-4 flex flex-col items-start lg:sticky lg:top-24">
              <span
                className="lp-stagger inline-flex items-center px-4 py-1.5 rounded-full bg-[#C81D08] text-white lp-ui-caps text-xs font-bold tracking-wider"
                style={{ transitionDelay: '0ms' }}
              >
                FAQ
              </span>

              <div className="mt-6 lg:mt-20 space-y-5">
                <p
                  className="lp-stagger text-sm sm:text-[15px] text-[#5C3A2E] leading-relaxed max-w-[30ch]"
                  style={{ transitionDelay: '100ms' }}
                >
                  Semua hal penting seputar Namirims, mulai dari batas cut-off skip, rollover kuota, jadwal libur, hingga aktivasi paket harian.
                </p>

                <div className="lp-stagger" style={{ transitionDelay: '180ms' }}>
                  {waHref ? (
                    <LabelSlideButton
                      variant="red"
                      iconSide="right"
                      href={waHref}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Hubungi Kami
                    </LabelSlideButton>
                  ) : (
                    <LabelSlideButton
                      variant="red"
                      iconSide="right"
                      href="/order"
                      onClick={(e) => handleRouteClick(e, '/order')}
                    >
                      Hubungi Kami
                    </LabelSlideButton>
                  )}
                </div>
              </div>
            </RevealBlock>

            {/* Right Column: Large 2-Line Display Heading + Rounded Pill Accordions */}
            <div className="lg:col-span-8 space-y-8">
              <RevealBlock className="text-left">
                <h2 id="faq-heading" className="m-0">
                  <span className="lp-mask-wrap -mb-2 sm:-mb-3">
                    <span
                      className="lp-mask-line lp-display text-[3.1rem] sm:text-[4.6rem] text-[#C81D08]"
                      style={{ transitionDelay: '0ms' }}
                    >
                      Frequently
                    </span>
                  </span>
                  <span className="lp-mask-wrap">
                    <span
                      className="lp-mask-line lp-display text-[3.1rem] sm:text-[4.6rem] text-[#240905]"
                      style={{ transitionDelay: '110ms' }}
                    >
                      Asked Questions
                    </span>
                  </span>
                </h2>
              </RevealBlock>

              <RevealBlock className="space-y-3" threshold={0.08}>
                {LANDING_FAQS.map((item, idx) => {
                  const isOpen = openFaqs.has(item.id);
                  return (
                    <div
                      key={item.id}
                      style={{ transitionDelay: `${40 + idx * 80}ms` }}
                      className="lp-stagger rounded-[28px] bg-[#EFE5D2] border border-[#E2D3B8] overflow-hidden transition-colors hover:bg-[#E7DAC1]"
                    >
                      <h3 className="m-0">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={`${item.id}-panel`}
                          onClick={() => toggleFaq(item.id)}
                          className="w-full min-h-[64px] px-6 py-4 text-left flex items-center justify-between gap-4"
                        >
                          <span className="text-[15px] sm:text-base font-semibold text-[#240905] leading-snug">
                            {item.question}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`w-8 h-8 rounded-full bg-[#C81D08] text-white inline-flex items-center justify-center shrink-0 transition-transform duration-200 ${
                              isOpen ? 'rotate-45 bg-[#2B0602] text-[#FCE130]' : ''
                            }`}
                          >
                            <IconPlus className="w-4 h-4" />
                          </span>
                        </button>
                      </h3>

                      <div
                        id={`${item.id}-panel`}
                        data-open={isOpen ? 'true' : 'false'}
                        className="lp-accordion-body"
                      >
                        <div className="lp-accordion-inner">
                          <p className="px-6 pb-5 pt-0.5 text-sm text-[#4A281E] leading-relaxed">
                            {item.answer}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </RevealBlock>
            </div>
          </div>
        </section>

        {/* SECTION 6: "ADA PERTANYAAN?" + TWO-STAGE GOLDEN YELLOW LOCATOR REVEAL */}
        <section
          id="area"
          className="lp-band-area py-14 sm:py-24 px-4 sm:px-6"
          aria-labelledby="area-heading"
        >
          <div className="max-w-[920px] mx-auto space-y-12">
            <RevealBlock className="text-center space-y-4">
              <span className="lp-mask-wrap">
                <span className="lp-mask-line lp-eyebrow" style={{ transitionDelay: '0ms' }}>
                  Masih Bingung?
                </span>
              </span>
              <h2>
                <span className="lp-mask-wrap">
                  <span
                    className="lp-mask-line lp-display text-[3.2rem] sm:text-[5rem] text-[#240905]"
                    style={{ transitionDelay: '90ms' }}
                  >
                    Ada Pertanyaan?
                  </span>
                </span>
              </h2>
              <p
                className="lp-stagger text-sm text-[#5C3A2E]"
                style={{ transitionDelay: '200ms' }}
              >
                Hubungi dapur atau langsung cek jadwal &amp; paket aktifmu di Portal Mahasiswa.
              </p>
              <div
                className="lp-stagger pt-1 flex flex-wrap justify-center gap-2.5"
                style={{ transitionDelay: '260ms' }}
              >
                {waHref ? (
                  <LabelSlideButton
                    variant="red"
                    href={waHref}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <IconWhatsApp className="w-4 h-4" />
                    Hubungi Admin WA
                  </LabelSlideButton>
                ) : (
                  <LabelSlideButton
                    variant="red"
                    href="/order"
                    onClick={(e) => handleRouteClick(e, '/order')}
                  >
                    Buka Portal /Order
                  </LabelSlideButton>
                )}
              </div>
            </RevealBlock>

            {/* Two-Stage Signature Reveal: Bold Golden Yellow Card + Deep Espresso Map */}
            <RevealBlock threshold={0.12}>
              <div data-parallax-speed="14" className="lp-parallax-shift">
                <div className="lp-locator-shell">
                  <div className="px-6 pt-12 pb-8 text-center space-y-4">
                    <span className="lp-mask-wrap">
                      <span
                        className="lp-mask-line lp-eyebrow tracking-[0.12em]"
                        style={{ transitionDelay: '240ms' }}
                      >
                        Rute Pengantaran Senin - Sabtu
                      </span>
                    </span>

                    <h3 id="area-heading" className="lp-mask-wrap">
                      <span
                        className="lp-mask-line lp-display text-[3.1rem] sm:text-[4.8rem] text-[#240905]"
                        style={{ transitionDelay: '320ms' }}
                      >
                        Area Antar
                      </span>
                    </h3>

                    <p
                      className="lp-stagger text-sm sm:text-base font-medium text-[#240905] max-w-[48ch] mx-auto"
                      style={{ transitionDelay: '400ms' }}
                    >
                      Pengantaran rutin ke 3 klaster utama sekitar kampus IPB Dramaga, lengkap dengan label nama, gedung, loker, dan catatan alergi.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-[740px] mx-auto text-left pt-2">
                      {DELIVERY_CLUSTERS.map((c, idx) => (
                        <div
                          key={c.code}
                          style={{ transitionDelay: `${450 + idx * 90}ms` }}
                          className="lp-stagger rounded-xl bg-[#2B0602] text-white p-3.5 space-y-1"
                        >
                          <p className="lp-ui-caps text-xs text-[#FCE130]">
                            {c.name}
                          </p>
                          <p className="text-xs text-white/90 leading-snug">{c.detail}</p>
                        </div>
                      ))}
                    </div>

                    <div className="lp-stagger pt-3" style={{ transitionDelay: '640ms' }}>
                      <LabelSlideButton
                        variant="dark"
                        href="/order"
                        onClick={(e) => handleRouteClick(e, '/order')}
                      >
                        Mulai Pesan Di /Order
                      </LabelSlideButton>
                    </div>
                  </div>

                  <div className="overflow-hidden">
                    <div data-parallax-speed="-10" className="lp-parallax-img">
                      <DramagaClusterMapSvg />
                    </div>
                  </div>
                </div>
              </div>
            </RevealBlock>
          </div>
        </section>
      </main>

      {/* SECTION 7: ACTION STRIP + DEEP ESPRESSO FOOTER */}
      <footer className="lp-dark-focus border-t border-white/15 bg-[#2B0602] text-white py-12 px-4 sm:px-6">
        <div className="max-w-[1160px] mx-auto space-y-10">
          <RevealBlock className="flex flex-col md:flex-row md:items-center justify-between gap-5 pb-8 border-b border-white/15">
            <div className="lp-stagger" style={{ transitionDelay: '0ms' }}>
              <p className="lp-display text-3xl sm:text-4xl text-[#FCE130]">
                Siap Langganan Katering Minggu Ini?
              </p>
              <p className="text-xs sm:text-sm text-[#FFE896] mt-1">
                Daftar pakai nomor WhatsApp aktif. Batas skip WIB: Siang &lt; 08:30, Malam &lt; 15:00.
              </p>
            </div>
            <div className="lp-stagger flex flex-wrap gap-3 shrink-0" style={{ transitionDelay: '120ms' }}>
              <LabelSlideButton
                variant="yellow"
                href="/order"
                onClick={(e) => handleRouteClick(e, '/order')}
              >
                Mulai Pesan (/Order)
              </LabelSlideButton>
              <LabelSlideButton
                variant="dark-outline"
                href="/admin"
                onClick={(e) => handleRouteClick(e, '/admin')}
              >
                Portal Dapur
              </LabelSlideButton>
            </div>
          </RevealBlock>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
            <div className="md:col-span-6 space-y-3">
              <div className="flex items-center gap-3">
                <img
                  src={namirimsLogo}
                  alt="Logo Namirims Catering"
                  width={42}
                  height={42}
                  className="w-[42px] h-[42px] object-contain shrink-0"
                />
                <div>
                  <p className="lp-display text-2xl text-[#FCE130]">Namirims Catering</p>
                  <p className="text-xs text-[#FFE896]">Dramaga, Bogor · Senin - Sabtu</p>
                </div>
              </div>
              <p className="text-xs text-white/85 max-w-[44ch] leading-relaxed">
                Sistem katering harian mahasiswa IPB dengan Web Portal mandiri dan integrasi antrean WhatsApp.
              </p>
            </div>

            <div className="md:col-span-6 grid grid-cols-2 gap-6 text-sm">
              <div className="space-y-2">
                <p className="lp-ui-caps text-xs tracking-widest text-[#FFE896]">Eksplorasi</p>
                <ul className="space-y-1.5 list-none p-0 m-0">
                  <li>
                    <a
                      href="#paket"
                      onClick={(e) => handleAnchorClick(e, '#paket')}
                      className="lp-ui-caps text-xs text-white hover:text-[#FCE130] no-underline inline-flex items-center min-h-[34px]"
                    >
                      Paket &amp; Harga ▸
                    </a>
                  </li>
                  <li>
                    <a
                      href="#menu"
                      onClick={(e) => handleAnchorClick(e, '#menu')}
                      className="lp-ui-caps text-xs text-white hover:text-[#FCE130] no-underline inline-flex items-center min-h-[34px]"
                    >
                      Menu Harian ▸
                    </a>
                  </li>
                  <li>
                    <a
                      href="#cara-skip"
                      onClick={(e) => handleAnchorClick(e, '#cara-skip')}
                      className="lp-ui-caps text-xs text-white hover:text-[#FCE130] no-underline inline-flex items-center min-h-[34px]"
                    >
                      Aturan Skip &amp; Alergi ▸
                    </a>
                  </li>
                  <li>
                    <a
                      href="#area"
                      onClick={(e) => handleAnchorClick(e, '#area')}
                      className="lp-ui-caps text-xs text-white hover:text-[#FCE130] no-underline inline-flex items-center min-h-[34px]"
                    >
                      Area Antar ▸
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <p className="lp-ui-caps text-xs tracking-widest text-[#FFE896]">Portal Aplikasi</p>
                <ul className="space-y-1.5 list-none p-0 m-0">
                  <li>
                    <a
                      href="/order"
                      onClick={(e) => handleRouteClick(e, '/order')}
                      className="lp-ui-caps text-xs text-[#FCE130] hover:underline no-underline inline-flex items-center min-h-[34px]"
                    >
                      Portal Mahasiswa (/Order) ▸
                    </a>
                  </li>
                  <li>
                    <a
                      href="/admin"
                      onClick={(e) => handleRouteClick(e, '/admin')}
                      className="lp-ui-caps text-xs text-white hover:text-[#FCE130] no-underline inline-flex items-center min-h-[34px]"
                    >
                      Portal Dapur (/Admin) ▸
                    </a>
                  </li>
                  <li>
                    <a
                      href="#faq"
                      onClick={(e) => handleAnchorClick(e, '#faq')}
                      className="lp-ui-caps text-xs text-white hover:text-[#FCE130] no-underline inline-flex items-center min-h-[34px]"
                    >
                      Frequently Asked Questions ▸
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </footer>

      {/* Light Editorial Mobile Navigation Drawer */}
      {menuOpen && (
        <div
          id="mobile-landing-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi mobile"
          className="lp-drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
        >
          <div ref={drawerPanelRef} tabIndex={-1} data-lenis-prevent className="lp-drawer-panel">
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#E8D6B5]">
                <div className="flex items-center gap-2.5">
                  <img
                    src={namirimsLogo}
                    alt="Logo Namirims Catering"
                    width={36}
                    height={36}
                    className="w-9 h-9 object-contain"
                  />
                  <span className="lp-display text-2xl text-[#C81D08]">Namirims</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Tutup menu navigasi"
                  className="w-11 h-11 rounded-full bg-[#FFF8EB] border border-[#E8D6B5] text-[#240905] inline-flex items-center justify-center"
                >
                  <IconClose className="w-5 h-5" />
                </button>
              </div>

              <nav className="flex flex-col gap-1" aria-label="Tautan mobile">
                {[
                  { href: '#paket', label: 'Paket & Harga' },
                  { href: '#menu', label: 'Menu Harian' },
                  { href: '#cara-skip', label: 'Aturan Skip & Alergi' },
                  { href: '#area', label: 'Area Antar' },
                  { href: '#faq', label: 'FAQ' },
                ].map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={(e) => handleAnchorClick(e, link.href)}
                    className="lp-display text-3xl text-[#240905] hover:text-[#C81D08] py-2.5 px-2 rounded-xl no-underline"
                  >
                    {link.label}
                  </a>
                ))}
              </nav>
            </div>

            <div className="space-y-2.5 pt-4 border-t border-[#E8D6B5]">
              <LabelSlideButton
                variant="yellow"
                href="/order"
                onClick={(e) => handleRouteClick(e, '/order')}
                className="w-full"
              >
                Pesan / Portal Mahasiswa
              </LabelSlideButton>
              <LabelSlideButton
                variant="light-outline"
                href="/admin"
                onClick={(e) => handleRouteClick(e, '/admin')}
                className="w-full"
              >
                Portal Dapur (Admin)
              </LabelSlideButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
