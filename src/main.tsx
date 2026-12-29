import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register Service Worker immediately for offline-first caching and PWA installability
registerSW({
  immediate: true,
});

createRoot(document.getElementById('root')!).render(<App />);
