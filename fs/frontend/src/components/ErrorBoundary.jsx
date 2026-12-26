import React from 'react';
import { RotateCw } from 'lucide-react';
import { Panel } from './Panel.jsx';
import './ErrorBoundary.css';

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
      <main className="error-page">
        <div className="error-page-frame">
          <Panel
            className="error-panel"
            title="Gangguan sistem"
            headingAs="p"
            meta="Namirims"
            bodyPad="md"
            bodyClassName="error-body"
            footer={
              <div className="error-actions">
                <a href="/" className="btn-ghost error-btn-secondary">
                  Kembali ke beranda
                </a>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="btn-primary-blue error-btn-primary"
                >
                  <RotateCw size={16} aria-hidden="true" />
                  <span>Muat ulang</span>
                </button>
              </div>
            }
          >
            <h1 className="error-title">Tampilan mengalami gangguan</h1>
            <p className="error-desc">
              Halaman tidak dapat ditampilkan saat ini. Muat ulang halaman untuk mencoba kembali, atau kembali ke beranda.
            </p>
          </Panel>
        </div>
      </main>
    );
  }
}
