import { useEffect, useState } from 'react';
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
  MENU_SHOWCASE_ITEMS,
  DELIVERY_CLUSTERS,
  LANDING_FAQS,
} from '../../data/landingData';
import { api } from '../../lib/api';
import { deliveryDays, featuredFirst, packagePhoto } from '../../lib/catalog';
import logo from '../../generated/namirims-logo-216.avif';
import { photo } from '../../lib/foodAssets';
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
export function LandingPage({ onNavigate } = {}) {
  function openInternal(event, href) {
    if (!onNavigate) return;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    onNavigate(href);
  }
  const [catalog, setCatalog] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.getPackages(controller.signal).then(({ data }) => {
      if (!Array.isArray(data?.packages)) throw new Error('Invalid catalog');
      if (!controller.signal.aborted) setCatalog(featuredFirst(data.packages));
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [attempt]);
  function toggleCatalog(event) {
    const toggleButton = event.currentTarget;
    setExpanded(!expanded);
    requestAnimationFrame(() => {
      if (!toggleButton.isConnected) return;
      const firstNew = document.querySelector('#catalog article:nth-child(4)');
      if (firstNew) {
        firstNew.querySelector('a')?.focus({ preventScroll: true });
        firstNew.scrollIntoView({ block: 'nearest' });
      } else {
        toggleButton.scrollIntoView({ block: 'center' });
      }
    });
  }

  const [filter, select] = useState('all');
  const [hasFiltered, setHasFiltered] = useState(false);
  const [open, toggle] = useState(false);
  function chooseFilter(id) {
    if (id === filter) return;
    setHasFiltered(true);
    select(id);
  }
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const targets = Array.from(
      document.querySelectorAll('.feast #paket, .feast #cara-skip .wrap, .feast #area .zones, .feast #faq')
    );
    const pending = targets.filter((el) => el.getBoundingClientRect().top > window.innerHeight * 0.96);
    if (!pending.length) return undefined;
    for (const el of pending) el.dataset.reveal = 'pending';
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.dataset.reveal = 'shown';
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' },
    );
    for (const el of pending) observer.observe(el);
    return () => {
      observer.disconnect();
      for (const el of pending) delete el.dataset.reveal;
    };
  }, []);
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
  const lowestPrice = catalog?.length
    ? Math.min(...catalog.map((p) => Math.round(p.price_idr / p.meals_included)))
    : null;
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
          <a className="gold" href="/order" onClick={(e) => openInternal(e, '/order')}>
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
            <img fetchPriority="high" {...photo('katsu', '(max-width: 700px) 122vw, (max-width: 1250px) 80vw, 970px')} alt="Bento katsu mentai dengan nasi, sayur, dan sambal" />
          </div>
          <div className="pitch">
            <h1>
              Katering harian
              <br />
              <em>anak IPB.</em>
            </h1>
            <p>
              {lowestPrice ? 'Masakan rumahan mulai ' + price(lowestPrice) + ' per porsi.' : 'Masakan rumahan untuk pagi dan sore.'}{' '}
              Kami antar ke kos dan asrama di Dramaga, Senin sampai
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
              <button key={id} aria-pressed={filter === id} onClick={() => chooseFilter(id)}>
                <Icon strokeWidth={1.45} />
                {name}
              </button>
            ))}
          </div>
          <p className="sr-only" role="status">{dishes.length} menu ditampilkan</p>
          <div key={filter} className={hasFiltered ? 'dishes dishes-swapped' : 'dishes'} data-count={dishes.length}>
            {dishes.map((d, index) => (
              <a key={d.id} href="#paket" className="dish">
                <span className={index === 0 ? 'dish-media-hero' : 'dish-media-cut'}>
                  <img loading="lazy" decoding="async" {...photo(d.slotId, index === 0
                    ? '(max-width: 700px) 92vw, (max-width: 1300px) 46vw, 610px'
                    : '(max-width: 700px) 29vw, (max-width: 1050px) 140px, 170px')} alt="" />
                </span>
                <div>
                  <span className="dish-tag">{d.tag.split(' / ')[0]}</span>
                  <h3>{d.title}</h3>
                  <p>{d.meta}</p>
                  <b>
                    Lihat pilihan paket <ArrowRight size={16} />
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
          {!catalog?.length && (
            <div className="catalog-message" role="status">
              <p>{failed ? 'Paket gagal dimuat. Periksa koneksimu.' : catalog
                ? 'Belum ada paket aktif.' : 'Pilih jadwal pagi, sore, atau keduanya. Harga dan kuota mengikuti katalog dapur.'}</p>
              {failed ? (
                <button className="gold" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>
                  Coba lagi
                </button>
              ) : <a className="gold" href="/order" onClick={(e) => openInternal(e, '/order')}>Buka portal pelanggan</a>}
            </div>
          )}
          <div className="deals" id="catalog">
            {(expanded ? catalog : catalog?.slice(0, 3))?.map((p) => (
              <article key={p.code}>
                <figure>
                  <img loading="lazy" {...photo(packagePhoto(p), '(max-width: 700px) 33vw, 230px')} alt="" />
                </figure>
                <div>
                  <h3>{p.name}</h3>
                  <strong>{price(p.price_idr)}</strong>
                  <p>
                    {p.meals_included} porsi · {price(Math.round(p.price_idr / p.meals_included))}/porsi
                  </p>
                  <p>{p.sessions_allowed.map((s) => s === 'morning' ? 'Pagi' : 'Sore').join(' & ')} · {deliveryDays(p.delivery_days)}</p>
                  <a
                    className="gold"
                    href={'/order?pkg=' + encodeURIComponent(p.code)}
                    aria-label={'Pilih Paket · ' + p.name}
                    onClick={(e) => openInternal(e, '/order?pkg=' + encodeURIComponent(p.code))}
                  >
                    Pilih Paket <ArrowRight size={17} />
                  </a>
                </div>
              </article>
            ))}
          </div>
          {catalog?.length > 3 && (
            <button
              type="button"
              className="catalog-toggle"
              aria-expanded={expanded}
              aria-controls="catalog"
              onClick={toggleCatalog}
            >
              {expanded ? 'Tampilkan lebih sedikit' : 'Lihat semua paket'}
              {!expanded && <span>{catalog.length}</span>}
              <ChevronDown size={19} strokeWidth={2.4} aria-hidden="true" />
            </button>
          )}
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
              <a className="gold" href="/order" onClick={(e) => openInternal(e, '/order')}>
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
          <div className="footer-strip">
            <div>
              <h2>Siap langganan minggu ini?</h2>
              <p>Daftar pakai nomor WhatsApp aktif. Batas skip WIB: pagi sebelum 00.00, sore sebelum 12.00.</p>
            </div>
            <a className="gold" href="/order" onClick={(e) => openInternal(e, '/order')}>
              Mulai Pesan <ArrowRight size={18} aria-hidden="true" />
            </a>
          </div>
          <div className="footer-columns">
            <div className="footer-brand">
              <Brand />
              <p>Katering harian mahasiswa IPB di Dramaga, Bogor. Pengantaran Senin–Sabtu.</p>
              <a className="footer-portal" href="/order" onClick={(e) => openInternal(e, '/order')}>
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
