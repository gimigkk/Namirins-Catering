# Namirims Landing Page — Alternating Section Background Rhythm Spec

**Date:** 2026-12-20
**Owner:** Frontend (`fs/frontend/`)
**Scope:** Public Landing Page (`/`) only — `/order` and `/admin` remain unchanged.

---

## 1. Objective
Eliminate the flat all-white monotony across Sections 1–6 while preserving the approved **Namirims Light Red & Yellow** identity (`Cormorant Garamond` + `Work Sans`, Namirims Red `#C81D08`, Logo Yellow `#FCE130`, Warm Cream `#FFF6E3`/`#FAF3E3`, Deep Espresso `#2B0602`). Every adjacent section MUST alternate background tone so no two consecutive bands share the same fill, on both Desktop (`1440px`) and Mobile (`375px`).

---

## 2. Locked 7-Section Color Rhythm Map

| # | Section | Full-Bleed Band Fill | Surface / Card Fill Inside | Top/Bottom Edge & Accent |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Hero** (`Makan Beres / Anti Ribet`) | `#FFFFFF` + soft warm radial spotlight (`rgba(252, 225, 48, 0.14)` → `rgba(255, 246, 227, 0.42)` → transparent) | Floating transparent food cutouts (desktop) / full-bleed dark-scrim auto-slider (mobile) | Subtle warm spotlight behind center headline; zero harsh box edges |
| **2** | **Paket Harian** (`#paket`) | Warm Cream `#FFF6E3` | Crisp White `#FFFFFF` `.lp-product-frame` (`border: #E8D6B5`) so kitchen photos pop | **Rising curved sheet** (`rounded-t-[36px]`, `border-t border-[#E8D6B5]`, soft upward shadow `0 -14px 36px rgba(36, 9, 5, 0.06)`) sliding over sticky Hero on desktop (`lg:-mt-28`) |
| **3** | **Menu Harian** (`#menu`) | Crisp White `#FFFFFF` | Butter-cream `#FFF4D2` framed photos (`border: #E8D6B5`), `#FFF8EB` filter pills | Clean horizontal cut from `#paket`; subtle dot-grid/hairline framing on desktop |
| **4** | **Skip Fleksibel** (`#cara-skip`) | **Full-Bleed Deep Espresso `#2B0602`** | Bold Namirims Red `#C81D08` angled `.lp-mission-stage` + Deep Espresso `#2B0602` `FeatureStampGraphic` (`border: #FCE130`) | Subtle organic arched top & angled bottom transition + faint warm dot pattern (`rgba(252, 225, 48, 0.06)`); heading & eyebrow switch to `#FCE130`, quote copy to `#FFFFFF`, attribution to `#FFE896` |
| **5** | **FAQ** (`#faq`) | **Ferea Warm Cream `#FAF3E3`** | **Tonal Almond/Sand `#EFE5D2`** rounded-pill accordions (`rounded-[28px]`, hover `#E7DAC1`, border `#E2D3B8`) | Clean editorial horizontal cut matching Ferea Cafe 2-column FAQ aesthetic |
| **6** | **Ada Pertanyaan & Area Antar** (`#area`) | Crisp White `#FFFFFF` | Signature arched **Golden Yellow `#FCE130`** `.lp-locator-shell` + `#2B0602` Dramaga SVG map | Clean transition from `#FAF3E3` FAQ, plus subtle warm radial/dot accent framing `Ada Pertanyaan?` before Footer |
| **7** | **Footer** | Deep Espresso `#2B0602` | `#2B0602` with `#FCE130` & `#FFE896` accents | Crisp top border `rgba(255, 255, 255, 0.14)` |

---

## 3. WCAG Contrast & Interactive Affordance Verification
- `#C81D08` on `#FFF6E3` (Warm Cream `#paket` prices & active tabs): `5.38:1` (**AA pass**)
- `#240905` on `#FFF6E3` (`#paket` titles): `17.5:1` (**AAA pass**)
- `#5C3A2E` on `#FFF6E3` (`#paket` descriptions): `9.2:1` (**AAA pass**)
- `#FCE130` on `#2B0602` (`#cara-skip` heading & eyebrow): `15.1:1` (**AAA pass**)
- `#FFFFFF` on `#2B0602` (`#cara-skip` mission quote): `18.3:1` (**AAA pass**)
- `#FFE896` on `#2B0602` (`#cara-skip` attribution): `15.26:1` (**AAA pass**)
- `#C81D08` on `#FAF3E3` (`#faq` "Frequently" headline): `5.23:1` (**AA pass**)
- `#240905` on `#EFE5D2` (`#faq` Almond accordion questions): `15.4:1` (**AAA pass**)
- `#4A281E` on `#EFE5D2` (`#faq` Almond accordion answers): `10.8:1` (**AAA pass**)
- **Keyboard Focus Rings:** `.lp-dark-focus` (`#FCE130` outline) applied to `#cara-skip` full-bleed dark band in addition to Navbar & Footer.

---

## 4. Cursor, Click Effects & Responsive Parity
1. **Desktop & Mobile Parity:** The exact same 7-band alternating rhythm applies on both Desktop (`1440px`) and Mobile (`375px`). On Mobile, `#paket` keeps the clean `rounded-t-[28px]` sheet cap below the Hero auto-slider without awkward negative overlap.
2. **Adaptive `LiquidCursor` & `ClickEffects`:** Add `.lp-band-dark` (applied to `#cara-skip`) to the Yellow (`#FCE130`) trigger selector in both `LiquidCursor.jsx` and `ClickEffects.jsx` so cursor droplets and sniper click bursts stay high-contrast Yellow across the entire Deep Espresso band, switching back to Namirims Red `#C81D08` on `#FFFFFF`, `#FFF6E3`, and `#FAF3E3`.
3. **Reduced Motion:** All color bands, rounded sheet geometry, and subtle background gradients remain fully visible under `prefers-reduced-motion: reduce` with zero motion side-effects.

---

## 5. Files to Update on Implementation
1. `fs/frontend/src/styles/landing.css` — Add band tokens (`--lp-band-cream`, `--lp-band-ferea`, `--lp-pill-sand`, `--lp-pill-sand-hover`), Hero radial glow, `.lp-band-paket` rising rounded sheet, `.lp-band-dark` (`#cara-skip` organic edge + subtle warm dot accent), `.lp-band-ferea` (`#faq`), and crisp `#FFFFFF` `.lp-product-frame`.
2. `fs/frontend/src/pages/landing/LandingPage.jsx` — Apply the section band classes, invert `#cara-skip` header typography for `#2B0602`, and switch `#faq` accordion pills to tonal Almond `#EFE5D2`.
3. `fs/frontend/src/components/LiquidCursor.jsx` & `fs/frontend/src/components/ClickEffects.jsx` — Include `.lp-band-dark` in the `#FCE130` adaptive color check.
