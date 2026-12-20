import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  CalendarDays,
  ConciergeBell,
  Heart,
  Menu,
  X,
  Soup,
  Utensils,
  MapPin,
  ChevronDown,
  CircleUserRound,
  Sunrise,
  Sunset,
  CalendarClock,
  ShieldCheck,
} from 'lucide-react';
import {
  LANDING_PACKAGES,
  MENU_SHOWCASE_ITEMS,
  DELIVERY_CLUSTERS,
  LANDING_FAQS,
} from '../../data/landingData';
import logo from '../../assets/namirims-logo.png';
import { HERO_FOOD_SLOTS, ALL_FOOD_BY_ID } from '../../lib/foodAssets';
import '../../styles/landing.css';

const filters = [
  ['all', 'Semua Menu', ConciergeBell],
  ['favorit', 'Favorit', Heart],
  ['bento', 'Bento', Utensils],
  ['ricebowl', 'Rice Bowl', Soup],
];
const links = [
  ['menu', 'Menu'],
  ['paket', 'Paket'],
  ['cara-skip', 'Cara Skip'],
  ['area', 'Area Antar'],
  ['faq', 'FAQ'],
];
const phone = String(import.meta.env.VITE_NAMIRIMS_WA_PHONE || '').replace(/\D/g, '');
const price = (n) => 'Rp' + n.toLocaleString('id-ID');
function Brand() {
  return (
    <a className="brand" href="/" aria-label="Namirims Catering">
      <img src={logo} alt="" width="46" height="46" />
      Namirims<small>Catering</small>
    </a>
  );
}
export function LandingPage() {
  const [filter, select] = useState('all');
  const [open, toggle] = useState(false);
  useEffect(() => {
    function revealAnswer() {
      const id = window.location.hash.slice(1);
      if (!LANDING_FAQS.some((q) => q.id === id)) return;
      const answer = document.getElementById(id);
      if (answer) {
        answer.open = true;
        answer.scrollIntoView({ block: 'center' });
      }
    }
    revealAnswer();
    window.addEventListener('hashchange', revealAnswer);
    return () => window.removeEventListener('hashchange', revealAnswer);
  }, []);
  useEffect(() => {
    if (!open) return;
    const trigger = document.querySelector('[aria-controls="links"]');
    const menu = document.getElementById('links');
    menu.querySelector('a')?.focus({ preventScroll: true });
    function dismiss(event) {
      if (event.type === 'keydown') {
        if (event.key !== 'Escape') return;
        trigger.focus();
      } else if (menu.contains(event.target) || trigger.contains(event.target)) return;
      toggle(false);
    }
    document.addEventListener('keydown', dismiss);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('keydown', dismiss);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  const dishes = MENU_SHOWCASE_ITEMS.filter((d) => filter === 'all' || d.filter.includes(filter));
  return (
    <div className="feast" id="beranda">
      <header className="banquet">
        <div className="wrap mast">
          <Brand />
          <nav aria-label="Utama" id="links" data-open={open}>
            {links.map(([id, name]) => (
              <a key={id} href={'#' + id} onClick={() => toggle(false)}>
                {name}
              </a>
            ))}
          </nav>
          <a className="gold" href="/order">
            <CircleUserRound size={19} />
            Portal Pelanggan
          </a>
          <button
            aria-label="Menu navigasi"
            aria-controls="links"
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
        <div className="wrap spread">
          <div className="plate">
            <img src="/katsu.webp" alt="Bento katsu mentai dengan nasi, sayur, dan sambal" />
          </div>
          <div className="pitch">
            <h1>
              Katering harian
              <br />
              <em>anak IPB.</em>
            </h1>
            <p>
              Masakan rumahan mulai Rp13.000 per porsi. Kami antar ke kos dan asrama di Dramaga, Senin sampai
              Sabtu.
            </p>
            <a className="gold" href="#paket">
              Pilih Paket <ArrowRight size={19} />
            </a>
          </div>
        </div>
      </header>
      <main className="paper">
        <section id="menu" className="wrap damask">
          <div className="section-line">
            <h2>
              Pilihan <em>Menu</em>
            </h2>
          </div>
          <div className="categories">
            {filters.map(([id, name, Icon]) => (
              <button key={id} aria-pressed={filter === id} onClick={() => select(id)}>
                <Icon strokeWidth={1.45} />
                {name}
              </button>
            ))}
          </div>
          <p className="sr-only" role="status">{dishes.length} menu ditampilkan</p>
          <div className="dishes" data-count={dishes.length}>
            {dishes.map((d) => (
              <a key={d.id} href={'/order?pkg=' + d.pkgCode} className="dish">
                <img src={ALL_FOOD_BY_ID[d.slotId].src} alt="" />
                <div>
                  <h3>{d.title}</h3>
                  <p>{d.meta}</p>
                  <b>
                    {LANDING_PACKAGES.find((p) => p.code === d.pkgCode)?.name} <ArrowRight size={16} />
                  </b>
                </div>
              </a>
            ))}
          </div>
        </section>
        <section id="paket" className="wrap" aria-labelledby="paket-heading">
          <h2 id="paket-heading" className="ornate">
            Pilihan <em>Paket</em>
          </h2>
          <div className="deals">
            {LANDING_PACKAGES.map((p) => (
              <article key={p.code}>
                <figure>
                  <img loading="lazy" src={HERO_FOOD_SLOTS.find((slot) => slot.id === p.photo).src} alt="" />
                </figure>
                <div>
                  <h3>{p.name}</h3>
                  <strong>{price(p.priceIdr)}</strong>
                  <p>
                    {p.meals} porsi · {price(p.perMealIdr)}/porsi
                  </p>
                  <p>{p.sessionsLabel} · Senin–Sabtu</p>
                  <a className="gold" href={'/order?pkg=' + p.code}>
                    Pilih Paket <ArrowRight size={17} />
                  </a>
                </div>
              </article>
            ))}
          </div>
        </section>
        <section className="guide" id="cara-skip">
          <div className="wrap">
            <div>
              <h2>
                Jadwal berubah?
                <br />
                <em>Kuota tetap aman.</em>
              </h2>
              <p>Pilih sesi di portal dan tekan Skip. Porsi pengganti otomatis masuk di akhir jadwal.</p>
              <a className="gold" href="/order">
                Atur Jadwal <CalendarDays size={18} />
              </a>
            </div>
            <ul>
              <li>
                <Sunrise />
                Skip makan pagi sebelum pukul 00.00 WIB.
              </li>
              <li>
                <Sunset />
                Skip makan sore sebelum pukul 12.00 WIB.
              </li>
              <li>
                <CalendarClock />
                Batal skip juga bisa sebelum batas waktu.
              </li>
              <li>
                <ShieldCheck />
                Catat alergi di profil untuk tim dapur.
              </li>
            </ul>
          </div>
        </section>
        <section id="area" className="wrap damask">
          <h2 className="ornate">
            Area <em>Pengantaran</em>
          </h2>
          <div className="zones">
            {DELIVERY_CLUSTERS.map((c) => (
              <article key={c.code}>
                <MapPin />
                <h3>{c.name}</h3>
                <p>{c.detail}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="faq" className="wrap">
          <h2 className="ornate">
            Tanya <em>Jawab</em>
          </h2>
          {LANDING_FAQS.map((q) => (
            <details id={q.id} key={q.id}>
              <summary>
                {q.question}
                <ChevronDown size={18} />
              </summary>
              <p>{q.answer}</p>
            </details>
          ))}
        </section>
      </main>
      <footer className="site-footer">
        <div className="wrap">
          <div className="footer-columns">
            <div className="footer-brand">
              <Brand />
              <p>Katering harian mahasiswa IPB di Dramaga, Bogor. Pengantaran Senin–Sabtu.</p>
              <a className="footer-portal" href="/order">
                Portal Pelanggan <ArrowRight size={18} aria-hidden="true" />
              </a>
            </div>
            <nav aria-label="Katering">
              <h2>Katering</h2>
              <a href="#menu">Daftar menu</a>
              <a href="#paket">Pilihan paket</a>
              <a href="#area">Area pengantaran</a>
            </nav>
            <nav aria-label="Bantuan pelanggan">
              <h2>Bantuan</h2>
              <a href="#cara-skip">Cara skip makan</a>
              <a
                href="#faq-payment"
                onClick={() => {
                  document.getElementById('faq-payment').open = true;
                }}
              >
                Cara pembayaran
              </a>
              <a href="#faq">Tanya jawab</a>
              <a href="#faq-data" onClick={() => { document.getElementById('faq-data').open = true; }}>
                Penggunaan data
              </a>
              {phone && <a href={'https://wa.me/' + phone}>Chat WhatsApp</a>}
            </nav>
          </div>
          <div className="footer-base">
            <small>© {new Date().getFullYear()} Namirims Catering</small>
            <a href="#beranda">
              Ke atas <ArrowUp size={16} aria-hidden="true" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
