import '@fontsource-variable/archivo/wght.css'
import '@fontsource-variable/big-shoulders/wght.css'
import './app/styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { DexiePracticeRepository } from './storage/dexieRepository'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App repository={new DexiePracticeRepository()} />
  </StrictMode>,
)
