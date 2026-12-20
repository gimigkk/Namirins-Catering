import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { DrawerProvider } from './components/Drawer.jsx';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <DrawerProvider>
      <App />
    </DrawerProvider>
  </React.StrictMode>,
);
import './styles/namirims.css';
