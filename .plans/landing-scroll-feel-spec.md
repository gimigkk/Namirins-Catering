# Namirims Landing Page — Smooth Scroll & Choreography Specification

- **Status:** Locked via `/interview` (Ready for Implementation)
- **Target Scope:** `fs/frontend/` Landing Page (`/`) ONLY — zero changes to `/order` or `/admin` scroll behavior.
- **Root Problem Solved:** Discrete Windows mouse-wheel stepping (~100px jumps), per-frame React state re-renders (`setHeroProgress`) during scroll, long empty maroon dead-zone between Hero exit and `#paket`, and late/missing lower-section reveals on fast scroll.

---

## 1. Scroll Engine Architecture (`lenis`)

- **Dependency:** Install `lenis` in `fs/frontend/package.json` (lightweight ~4 kB gzipped smooth inertia scroll engine used across editorial Awwwards sites).
- **Route Isolation:**
  - Mount `Lenis` **exclusively inside `LandingPage.jsx`** (`/`).
  - Destroy cleanly (`lenis.destroy()` + cancel `requestAnimationFrame`) on unmount when navigating to `/order` or `/admin` so operational dashboards and student skip calendars keep instant native scrolling.
- **Tuned Physics ("Balanced Silky"):**
  - `lerp: 0.09`
  - `wheelMultiplier: 0.95`
  - `smoothWheel: true`
  - `syncTouch: false` (native iOS/Android touch momentum preserved untouched on phones/tablets)
  - Automatically bypassed completely when `window.matchMedia('(prefers-reduced-motion: reduce)').matches` is `true`.
- **Drawer & Modal Safety:**
  - When mobile navigation drawer (`menuOpen === true`) opens, call `lenis.stop()`; resume with `lenis.start()` on close/Escape.
- **Smooth Anchor Navigation:**
  - Intercept in-page `#paket`, `#menu`, `#cara-skip`, `#area`, `#faq` clicks on Landing Page and call `lenis.scrollTo(targetEl, { offset: -78, duration: 1.15 })` (falls back to native `scrollIntoView` when reduced motion is enabled).

---

## 2. Zero-React-Re-Render Animation Pipeline (60–120fps)

Replace `useState(heroProgress)` & `useState(pointer)` scroll/mouse updates with **direct DOM CSS custom property updates** inside the single Lenis `requestAnimationFrame` loop — **0 React re-renders while scrolling or moving the mouse**.

### CSS Custom Properties Updated Per Frame on Hero Track (`heroTrackRef`)
- `--hero-p`: smoothstepped scroll exit progress `0 -> 1` (smoothed via `easedP = p * p * (3 - 2 * p)`).
- `--mx`, `--my`: gently lerped normalized mouse pointer coordinates (`-0.5 .. +0.5`, lerped at `0.12` per frame so cursor depth parallax feels buttery rather than twitchy).

### Pure CSS `calc()` Choreography Driven by `--hero-p`, `--mx`, `--my`
All Hero elements read these variables directly on the GPU compositor thread (`transform` + `opacity` only):
- **Headline (`MAKAN BERES`), Eyebrow, `(ANTI RIBET)`, & CTAs:**
  - `transform: translate3d(0, calc(var(--hero-p) * -220px), 0)`
  - `opacity: clamp(0, calc(1 - var(--hero-p) * 1.15), 1)`
- **4 Transparent Food Cutouts (`hero-cutout-1..4.png`):**
  - Left pair (`--dir-x: -1`), right pair (`--dir-x: 1`), top (`--dir-y: -1`), bottom (`--dir-y: 1`):
  - `transform: translate3d(calc(var(--dir-x) * var(--hero-p) * 380px + var(--mx) * var(--depth) * (1 - var(--hero-p))), calc(var(--dir-y) * var(--hero-p) * 40px + var(--my) * var(--depth) * (1 - var(--hero-p))), 0) rotate(calc(var(--dir-x) * var(--hero-p) * 16deg)) scale(calc(1 - var(--hero-p) * 0.12))`
  - `opacity: clamp(0, calc(1 - var(--hero-p) * 1.15), 1)`
- **Center Namirims Emblem:**
  - `transform: translate3d(0, calc(var(--hero-p) * 240px), 0) scale(calc(1 - var(--hero-p) * 0.3)) rotate(calc(var(--hero-p) * 10deg))`
  - `opacity: clamp(0, calc(1 - var(--hero-p) * 1.1), 1)`

---

## 3. Tight Hero-to-Paket Overlap (Zero Dead Maroon Void)

- **Hero Track Height (Desktop `>= 1024px`):** Tighten `.lp-hero-track` from `235dvh` -> **`148dvh`**.
- **Seamless Cross-Overlap into `#paket`:** Pull `#paket` gently upward on desktop (`lg:-mt-28 relative z-20`) so around **60–75% of the Hero exit**, as the center Namirims logo drifts downward and the 4 cutouts exit to the sides, `"Pilihan Paket Harian Untuk Kuliahmu..."` and the category tabs are ALREADY gliding into view with **zero blank maroon screen**.

---

## 4. Lower-Section Directional Reveal & Subtle Scroll Parallax

### Directional `useSectionInView` (Fast Enter, Below-Viewport-Only Reset)
- **Trigger threshold:** Low (`threshold: [0, 0.05]`, `rootMargin: '0px 0px -24px 0px'`) so content starts animating immediately on entering the viewport and never shows a dark blank gap during fast scroll.
- **Smart Reset Rule:** Only reset `inView -> false` when `!entry.isIntersecting && entry.boundingClientRect.top > window.innerHeight` (i.e. when the user has scrolled **above** the section so it sits completely below the bottom edge of the viewport). Scrolling back upward from below keeps already-seen sections crisp and visible immediately without hiding them!

### Subtle Zero-Re-Render Parallax on Menu Gallery & Area Locator
- Inside the same Lenis `raf` loop, elements tagged with `data-parallax-speed="<px>"` (Menu Showcase 40/60 photo frames & Arched `AREA ANTAR` card) receive a single GPU `--py` custom property based on their normalized viewport progress (`-1 .. +1`):
  - Menu Showcase photos: subtle inner image vertical travel (`±18px` inside `overflow: hidden` with `scale(1.08)` so edges never show!).
  - Area Locator map & arched card: subtle depth offset (`±14px`).
- Automatically `0px` on mobile (`< 1024px`) and under `prefers-reduced-motion: reduce`.

---

## 5. Files to Update (`fs/frontend/` Only)

1. `fs/frontend/package.json` — Add `lenis` dependency.
2. `fs/frontend/src/styles/landing.css` — Add CSS-variable-driven Hero exit transforms (`--hero-p`, `--mx`, `--my`), tighten `.lp-hero-track` to `148dvh`, add `.lp-parallax-img` (`--py`), and preserve `prefers-reduced-motion` fallbacks.
3. `fs/frontend/src/pages/landing/LandingPage.jsx` — Integrate scoped `Lenis` instance (`lerp: 0.09`, `wheelMultiplier: 0.95`, `syncTouch: false`), single `raf` loop updating `--hero-p`, `--mx`, `--my`, and `[data-parallax-speed]` `--py` directly on DOM nodes, smooth `lenis.scrollTo` on anchor links, `lenis.stop()/start()` on mobile drawer toggle, tight `#paket` overlap, and directional below-viewport reset in `useSectionInView`.

---

## 6. Verification Criteria

1. `cd fs/frontend && npm run build` passes with 0 errors and 0 warnings.
2. Scrolling `/` with a Windows mouse wheel glides smoothly with balanced inertia (`lerp: 0.09`) and zero step-jumping.
3. Scrolling from Hero -> `#paket` transitions seamlessly without any empty maroon void; scrolling back to the top reverses the Hero animation smoothly.
4. Clicking `#paket`, `#menu`, `#cara-skip`, `#area`, `#faq` glides smoothly to the exact offset below the sticky red navbar.
5. Navigating to `/order` or `/admin` destroys Lenis cleanly and restores instant native scroll.
6. `prefers-reduced-motion: reduce` disables Lenis and all parallax/transforms cleanly.
