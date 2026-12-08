import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Eagerly register the service worker so PWABuilder and browsers detect an active sw.js immediately.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
    // Fallback handled by registerSW.js on window load
  });
}

createRoot(document.getElementById('root')!).render(<App />);
