import { useState } from 'react'
import { message } from '../app/hooks'
import type { GateProps } from './session'

export function SignInScreen({ phase, signIn, signInForTest, switchAccount, useWithoutSignIn }: GateProps) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = (work: () => Promise<void>) => async () => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const problem = error ?? (phase.at === 'signed-out' ? phase.error : null)
  return (
    <main className="sign-in">
      <h1>LFC<br />Volleyball</h1>
      <div className="sign-in-body">
        {phase.at === 'opening' && <p role="status">Opening…</p>}
        {phase.at === 'refused' && (
          <>
            <h2>No access yet</h2>
            <p role="alert">{phase.email} is not on the staff list. Ask an admin to add this exact address, then try again.</p>
            <div className="actions">
              <button className="primary" onClick={() => location.reload()}>Try again</button>
              <button disabled={busy} onClick={run(switchAccount)}>Use another account</button>
            </div>
          </>
        )}
        {phase.at === 'unreachable' && (
          <>
            <h2>Connect once to get started</h2>
            <p role="alert">{phase.text} After the first sign-in, the app works offline.</p>
            <button className="primary" onClick={() => location.reload()}>Try again</button>
          </>
        )}
        {phase.at === 'signed-out' && (
          <>
            <h2>Staff sign-in</h2>
            <p>Practices, players and reports are shared with coaches your admin has added.</p>
            {problem && <p className="alert" role="alert">{problem}</p>}
            <button className="primary" disabled={busy} onClick={run(signIn)}>Sign in with Google</button>
            {import.meta.env.MODE === 'emulator' && (
              <form onSubmit={(e) => {
                e.preventDefault()
                void run(() => signInForTest(String(new FormData(e.currentTarget).get('email'))))()
              }}>
                <label>Test email<input name="email" /></label><button>Test sign-in</button>
              </form>
            )}
          </>
        )}
        {(phase.at === 'signed-out' || phase.at === 'unreachable') && (
          <p className="quiet">
            <button className="link" onClick={useWithoutSignIn}>Use without signing in</button>{' '}
            Practices stay on this device only. You can add them to the team later.
          </p>
        )}
      </div>
    </main>
  )
}
