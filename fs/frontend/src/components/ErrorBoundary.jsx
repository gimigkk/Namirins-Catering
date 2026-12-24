import React from 'react';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    if (import.meta.env.DEV) {
      console.error('Unhandled UI error:', error);
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: '24px',
          textAlign: 'center',
          background: '#fff5e8',
          color: '#351513',
          fontFamily: "var(--font-sans, 'Plus Jakarta Sans', system-ui, sans-serif)",
        }}
      >
        <div
          style={{
            maxWidth: '28rem',
            padding: '32px 24px',
            borderRadius: '24px',
            background: '#ffffff',
            border: '1px solid #ebd4b9',
            boxShadow: '0 12px 32px rgba(66, 16, 20, 0.08)',
          }}
        >
          <h1
            style={{
              margin: '0 0 10px',
              fontSize: '26px',
              fontWeight: 700,
              color: '#490c14',
              fontFamily: "var(--display, 'Fraunces', Georgia, serif)",
            }}
          >
            Tampilan mengalami gangguan
          </h1>
          <p style={{ margin: '0 0 22px', fontSize: '15px', lineHeight: 1.6, color: '#5b372c' }}>
            Halaman tidak dapat ditampilkan saat ini. Muat ulang untuk mencoba kembali.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                minHeight: '44px',
                padding: '10px 22px',
                borderRadius: '999px',
                border: 0,
                background: '#741422',
                color: '#fff8ed',
                fontWeight: 700,
                fontSize: '14px',
                cursor: 'pointer',
              }}
            >
              Muat ulang
            </button>
            <a
              href="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: '44px',
                padding: '10px 22px',
                borderRadius: '999px',
                border: '1px solid #d7b99e',
                color: '#490c14',
                fontWeight: 700,
                fontSize: '14px',
                textDecoration: 'none',
              }}
            >
              Kembali ke beranda
            </a>
          </div>
        </div>
      </main>
    );
  }
}
