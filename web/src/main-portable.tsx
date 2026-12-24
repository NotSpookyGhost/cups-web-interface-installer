import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './portable.css';
import PortableApp from './PortableApp';
import { ErrorBoundary } from './components/ErrorBoundary';
createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary where="CUPS Web UI Portable"><PortableApp/></ErrorBoundary></StrictMode>);
