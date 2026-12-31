import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/big-shoulders/wght.css'
import './styles/tokens.css'
import './styles/shell.css'
import './styles/forms.css'
import './styles/reports.css'
import './styles/record.css'
import './styles/lineups.css'
import './styles/scouting.css'
import './styles/slides.css'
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
