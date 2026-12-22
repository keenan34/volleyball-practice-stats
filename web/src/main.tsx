import '@fontsource-variable/archivo/wght.css'
import '@fontsource-variable/big-shoulders/wght.css'
import './app/styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { SessionProvider } from './cloud/session'
import { SignInScreen } from './cloud/SignInScreen'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider gate={(g) => <SignInScreen {...g} />}>{(repository) => <App repository={repository} />}</SessionProvider>
  </StrictMode>,
)
