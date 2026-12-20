import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import './styles/app.css';
import { DrawerProvider } from './components/Drawer.jsx';
import App from './App.jsx';

const root = document.getElementById('root');
const app = <React.StrictMode>
  <DrawerProvider>
    <App />
  </DrawerProvider>
</React.StrictMode>;
if (root.hasChildNodes() && window.location.pathname === '/') {
  hydrateRoot(root, app);
} else {
  createRoot(root).render(app);
}
import './styles/namirims.css';
