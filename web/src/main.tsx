import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* The last resort: a crash anywhere shows a message, not a blank page. */}
    <ErrorBoundary where="the web interface">
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
