import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app'
import '@/app/styles/index.css'
import { clearLegacyBrowserData } from '@/shared/lib'

// The browser-based version kept cameras, zones and a Replicate key here; none of it is used now.
clearLegacyBrowserData()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
