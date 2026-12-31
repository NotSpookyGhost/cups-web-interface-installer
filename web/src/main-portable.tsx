import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './portable.css';
import PortableApp from './PortableApp';
import { ErrorBoundary } from './components/ErrorBoundary';
// Apply the OS appearance before the first React render; PortableApp also
// listens for preference changes so an open window updates immediately.
document.documentElement.classList.toggle('dark', window.matchMedia('(prefers-color-scheme: dark)').matches);
createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary where="CUPS Web UI Portable"><PortableApp/></ErrorBoundary></StrictMode>);
