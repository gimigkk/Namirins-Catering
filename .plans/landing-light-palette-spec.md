# Namirims Landing Page — Light Editorial Red & Yellow Color Palette Specification

- **Status:** Locked via `/interview` (Ready for Implementation)
- **Target Scope:** Public Landing Page (`/`) ONLY (`fs/frontend/src/styles/landing.css`, `fs/frontend/src/pages/landing/LandingPage.jsx`, and `<meta name="theme-color">` in `fs/frontend/index.html` if desired). Zero changes to `/order` (Student Portal) or `/admin` (Admin Dashboard).
- **Design Goal:** Transition the Landing Page from a dark maroon canvas (`#2B0602`) to a crisp, appetizing **pure white canvas (`#FFFFFF`)** anchored by official **Namirims Red (`#C81D08`)** and **Namirims Golden Yellow (`#FCE130`)**, with warm cream secondary surfaces (`#FFF8EB` / `#FFF4D2`), bold brand color blocks on the lower statement sections, and verified WCAG AA/AAA contrast across every interactive & text pair.

---

## 1. Locked Color Tokens & WCAG Contrast Matrix

| Token | Hex | Role | Contrast Verified |
| :--- | :---: | :--- | :--- |
| `--lp-canvas` | `#FFFFFF` | Primary page background (Hero, Paket, Menu, FAQ, Area wrapper) | Base |
| `--lp-surface` | `#FFF8EB` | Soft warm cream secondary surfaces (FAQ pills, subtle tag chips, mobile menu accents) | `9.47:1` w/ `#5C3A2E` (AAA) |
| `--lp-frame` | `#FFF4D2` | Irregular wavy package backdrop (`.lp-product-frame`) & Menu photo frame fill | `5.26:1` w/ `#C81D08` (AA) |
| `--lp-border` | `#E8D6B5` | Subtle warm borders on cream cards, FAQ pills, dividers | Structural |
| `--lp-ink` | `#240905` | Deep Espresso primary ink (sublines, card titles, text on white/cream/yellow) | `18.81:1` on White / `14.29:1` on Yellow (AAA) |
| `--lp-ink-muted` | `#5C3A2E` | Warm Cocoa body text (descriptions, meta, FAQ answers on white/cream) | `10.00:1` on White / `9.47:1` on Cream (AAA) |
| `--lp-red` | `#C81D08` | Namirims Brand Red (Sticky Navbar, primary giant display headlines, primary CTAs, `#cara-skip` angled stage) | `5.78:1` on White / White on Red (AA) |
| `--lp-red-hover` | `#A91605` | Hover/active darker red | `7.49:1` on White (AAA) |
| `--lp-yellow` | `#FCE130` | Official Logo Yellow (primary Hero CTA, Navbar `Pesan`, active pills/tabs, `AREA ANTAR` arched card, stamp accents) | `14.29:1` w/ `#240905` (AAA) |
| `--lp-yellow-hover` | `#EFD214` | Hover/active yellow | `12.60:1` w/ `#240905` (AAA) |
| `--lp-deep` | `#2B0602` | Deep Espresso/Maroon for Footer, Dramaga Cluster Map SVG, and Skip Stage stamp card | `18.59:1` w/ White / `14.12:1` w/ Yellow (AAA) |
| `--lp-deep-inset` | `#1C0301` | Deeper inset for stamp sub-tiles & dark hover states | `19.60:1` w/ White (AAA) |
| `--lp-gold-on-dark` | `#FFE896` | Warm soft butter-gold for secondary text strictly on `#2B0602` Footer | `15.26:1` on `#2B0602` (AAA) |

### Hard Contrast Guardrails
- **Never render `#FCE130` yellow text on `#FFFFFF` or `#FFF8EB`** (fails WCAG at `1.27:1`). On light surfaces, yellow is strictly a **fill/background** paired with `#240905` Espresso text.
- **On the `#C81D08` Red Skip Stage:** all body copy uses `#FFFFFF` (`5.78:1` AA), active tab pills use `bg-[#FCE130] text-[#240905]` (`14.29:1` AAA), and inactive tabs use `text-white/90 hover:bg-[#A91605]`.
- **Focus rings (`:focus-visible`):** `#C81D08` (3px solid, 3px offset) on light canvas/cream/yellow sections; `#FCE130` (3px solid, 3px offset) inside `#C81D08` Navbar, `#C81D08` Skip stage, and `#2B0602` Footer.

---

## 2. Section-by-Section Color Mapping

### Navbar (Sticky Floating Pill)
- **Bar:** Signature **Namirims Red (`#C81D08`)** rounded `15px` pill floating over white with subtle warm elevation shadow (`0 10px 28px rgba(36, 9, 5, 0.14)`).
- **Links:** White (`#FFFFFF`) -> hover `rgba(36, 9, 5, 0.22)` + `#FCE130`.
- **Buttons:** `Portal Dapur` in Deep Espresso (`#240905`, white text) and `Pesan` in **Logo Yellow (`#FCE130`, `#240905` bold text)**.

### Section 1: Hero (`#FFFFFF` Canvas)
- **Eyebrow:** `NAMIRIMS CATERING · IPB DRAMAGA` in `#5C3A2E`; bracket accent (`◂ KATERING HARIAN MAHASISWA ▸`) in `#C81D08` inside a subtle `#FFF4D2` pill or crisp `#C81D08` uppercase label.
- **Giant Display Typography:**
  - `MAKAN BERES` -> **Namirims Red (`#C81D08`)**
  - Center emblem -> Official `namirims-logo.png` (unchanged)
  - `(ANTI RIBET)` -> **Deep Espresso (`#240905`)**
- **CTAs:**
  - Primary: `◂ LIHAT PAKET ▸` -> **Yellow (`#FCE130`)** fill, `#240905` ink, subtle `1px solid #E5C812` border so yellow button edges stay sharp on white.
  - Secondary: `◂ KELOLA SKIP ▸` -> **Namirims Red (`#C81D08`)** fill, `#FFFFFF` text.
- **4 Floating Food Cutouts (`hero-cutout-1..4.png`):**
  - Remain frameless floating cutouts with a **crisper warm contact shadow** (`drop-shadow(0 18px 24px rgba(36, 9, 5, 0.22)) drop-shadow(0 4px 8px rgba(36, 9, 5, 0.14))`) so translucent rims on the salad box and rice bowl remain sharply separated from `#FFFFFF`.
  - Hover dish badge: `#240905` Espresso pill with `#FCE130` yellow text (or `#FCE130` pill with `#240905` text + `1px solid #240905`).

### Section 2: Pilihan Paket (`#paket` on `#FFFFFF`)
- **Intro & Category Tabs:** Intro in `#5C3A2E`; active tab in `#C81D08` with `2px` `#C81D08` underline and `#FCE130` number badge (`#240905` text); inactive tabs in `#5C3A2E` with `#FFF4D2` badge.
- **Wavy Package Backdrop (`.lp-product-frame`):** **Warm Butter-Cream (`#FFF4D2`)** replacing dark `#1C0301`, with `#C81D08` red tag pill (`10 PORSI - SIANG`, etc.).
- **Card Text & CTAs:** Package title in `#240905`, price in **Namirims Red (`#C81D08`)**, per-meal & summary in `#5C3A2E`. Dual buttons: `Pilih Paket` (Red filled `#C81D08`) + `Aturan Skip` (Ghost outlined `1.5px solid #240905` text `#240905`, hover fills `#FFF8EB` & `#C81D08` border/text).
- **Carousel Arrows & Dots:** Red circular arrows (`#C81D08`, white icon); dots `#C81D08` active / `#E8D6B5` inactive.

### Section 3: Menu Harian (`#menu` on `#FFFFFF`)
- **Filter Pills:** Active pill `bg-[#FCE130] text-[#240905] border border-[#240905]/15 font-black`; inactive pills `bg-[#FFF8EB] text-[#5C3A2E] border border-[#E8D6B5] hover:border-[#C81D08] hover:text-[#C81D08]`.
- **Display Header:** Eyebrow `◂ MASAK SEGAR SETIAP HARI ▸` in `#C81D08`; Giant `MENU HARIAN` in **Namirims Red (`#C81D08`)**.
- **Asymmetric Photo Cards:** Photo mask container uses `#FFF4D2` loading fill; tag chip in `#FFF4D2` with `#240905` bold text; dish title in `#240905`; meta in `#5C3A2E`; CTA in `#C81D08` filled. Bottom CTA `◂ LIHAT SEMUA PAKET DI /ORDER ▸` in `#240905` outlined ghost button.

### Section 4: Skip Fleksibel (`#cara-skip` — High-Impact Red Brand Block)
- **Section Header (on `#FFFFFF`):** Bracket eyebrow `#C81D08`, Giant `SKIP FLEKSIBEL` in `#C81D08`, quote in `#240905`, caption `DAPUR PUSAT NAMIRIMS · DRAMAGA BOGOR` in `#5C3A2E`.
- **Angled Stage Panel (`.lp-mission-stage`):** Transitions from dark `#1C0301` to **Bold Namirims Red (`#C81D08`)**!
  - Left 4 vertical tabs: active pill **`bg-[#FCE130] text-[#240905] font-black`**; inactive tabs `text-white/90 hover:bg-[#A91605] hover:text-white`.
  - Center explanation: headline & body in crisp `#FFFFFF` (`5.78:1` AA); CTA button in **Yellow (`#FCE130`, `#240905` ink)** so it pops sharply on the Red stage.
  - Right Morphing Stamp (`FeatureStampGraphic`): flips to **Deep Espresso (`#2B0602`)** container with `#FCE130` yellow numerals/badges & `#1C0301` inner tiles so it stands out sharply against the `#C81D08` Red stage!

### Section 5: Tanya Jawab (`#faq` on `#FFFFFF`)
- **Display Header:** `TANYA JAWAB` in **Namirims Red (`#C81D08`)**, `NAMIRIMS` in **Deep Espresso (`#240905`)**, subtitle in `#5C3A2E`.
- **Accordion Pills:** Soft warm cream (`#FFF8EB`) with subtle border (`1px solid #E8D6B5`), hover `#FFF2D1`, question title in `#240905`, answer body in `#5C3A2E`, toggle arrow `↓` in **Namirims Red (`#C81D08`)**.

### Section 6: Ada Pertanyaan & Area Antar (`#area` — Bold Yellow Statement Card + Dark Map)
- **"Ada Pertanyaan?" Header (on `#FFFFFF`):** Bracket eyebrow `#C81D08`, `ADA PERTANYAAN?` in `#240905`, helper text `#5C3A2E`, CTA in `#C81D08` filled.
- **Arched Locator Card (`.lp-locator-shell`):** **Official Golden Yellow (`#FCE130`)** with crisp `1.5px solid #240905` border:
  - Eyebrow `#C81D08`, Giant `AREA ANTAR` in `#240905`, description in `#240905`/90.
  - 3 Cluster sub-cards: `#240905` Espresso cards with `#FCE130` cluster code/name & `#FFFFFF` detail (high contrast `14.29:1` & `18.81:1`).
  - CTA `◂ MULAI PESAN DI /ORDER ▸`: `#C81D08` Red filled or `#240905` Espresso dark button (`lp-btn-dark`).
  - **Dramaga Map SVG (`DramagaClusterMapSvg`):** Kept **Deep Espresso/Maroon (`#2B0602` / `#3D0B04`)** with `#FCE130` yellow & `#C81D08` red cluster pins for crisp contrast anchoring the bottom of the yellow card.

### Section 7: Footer & Mobile Drawer
- **Footer:** **Deep Espresso/Maroon (`#2B0602`)** with `#FCE130` display CTA, `#FFE896` subcopy, `#FFFFFF` links, yellow `Mulai Pesan` CTA, and white-outlined `Portal Dapur` button.
- **Mobile Navigation Drawer:** Clean light panel (`#FFFFFF` background, `#240905` display links, `#C81D08` hover, `#FFF8EB` close button, `#FCE130` & `#C81D08` bottom action buttons) so opening the menu on mobile matches the crisp white landing page seamlessly.

---

## 3. Files to Update (Implementation Phase)

1. `fs/frontend/src/styles/landing.css` — Update `--lp-*` CSS variables, ghost button light/dark variants, focus ring rules, `.lp-product-frame` (`#FFF4D2`), `.lp-mission-stage` (`#C81D08`), `.lp-locator-shell` (`#FCE130`), `.lp-drawer-panel` (light), and cutout drop-shadow utility.
2. `fs/frontend/src/pages/landing/LandingPage.jsx` — Apply the updated light-canvas text/surface classes across Sections 1–7, flip `FeatureStampGraphic` container to `#2B0602` on the Red Skip stage, and preserve all Lenis smooth-scroll, per-block `RevealBlock`, and accessibility behavior untouched.

---

## 4. Verification Criteria

1. `cd fs/frontend && npm run build` passes with 0 errors and 0 warnings.
2. Zero yellow-on-white or low-contrast text pairs anywhere (all pairs meet locked WCAG AA/AAA matrix above).
3. All 4 transparent food cutouts in Hero remain clearly visible against `#FFFFFF` (including translucent salad/bowl rims).
4. `/order` and `/admin` styling remain 100% unaffected.
5. `EM_DASH_MATCHES: 0` across landing files; `prefers-reduced-motion` and keyboard focus rings remain intact.
