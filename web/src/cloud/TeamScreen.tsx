import { useCallback, useState, type FormEvent } from 'react'
import { message, useLoad } from '../app/hooks'
import { Confirm, Note, Page, type Said } from '../app/ui'
import type { DexiePracticeRepository } from '../storage/dexieRepository'
import { formatDate } from '../app/format'
import { isScoutingKey, type ScoutingData } from '../scouting/sharing'
import { SET_NAMES_KEY } from '../scouting/setNames'
import { LINEUPS_KEY } from '../storage/dexieRepository'
import { useTeam } from './session'
import { ROLE_LABEL, type Member, type PracticeData, type Role } from './types'

const EXPLAIN: Record<Role, string> = {
  admin: 'Everything coaches can do, plus people, roster, targets and Excel imports.',
  coach: 'Record practices, fix reps, and see and export reports.',
}

function People({ me }: { me: Member }) {
  const { data, error, reload } = useLoad(useCallback(async () => (await import('./firebase')).listMembers(), []))
  const [note, setNote] = useState<Said>(null)
  const [removing, setRemoving] = useState<Member | null>(null)
  const run = async (work: () => Promise<void>, done: string) => {
    try {
      await work()
      setNote({ text: done })
      reload()
      return true
    } catch (e) {
      setNote({ text: message(e), bad: true })
      return false
    }
  }
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const read = (k: string) => String(new FormData(form).get(k)).trim()
    const email = read('email').toLowerCase()
    if (data?.some((m) => m.email === email)) return setNote({ text: `${email} is already on the list.`, bad: true })
    const saved = await run(
      async () => (await import('./firebase')).saveMember({ email, name: read('name'), role: read('role') as Role }),
      `Added ${email}. They can now sign in with that Google account.`,
    )
    if (saved) form.reset()
  }
  return (
    <section className="panel card" aria-label="People">
      <h2>People</h2>
      <Note note={note} error={error} />
      <ul className="people">
        {data?.map((m) => (
          <li key={m.email}>
            <span><strong>{m.name || m.email}</strong>{m.name && <span>{m.email}</span>}</span>
            {m.email === me.email ? <span className="quiet">You, {ROLE_LABEL[m.role]}</span> : (
              <>
                <select aria-label={`Role for ${m.email}`} value={m.role} onChange={(e) => {
                  const role = e.target.value as Role
                  void run(async () => (await import('./firebase')).saveMember({ ...m, role }), `${m.name || m.email} is now ${role === 'admin' ? 'an admin' : 'a coach'}.`)
                }}>
                  <option value="coach">Coach</option><option value="admin">Admin</option>
                </select>
                <button aria-label={`Remove ${m.email}`} onClick={() => setRemoving(m)}>Remove</button>
              </>
            )}
          </li>
        ))}
      </ul>
      <h3>Add someone</h3>
      <form className="add-person" onSubmit={add}>
        <label>Google email<input name="email" type="email" required autoComplete="off" /></label>
        <label>Name<input name="name" maxLength={60} autoComplete="off" /></label>
        <label>Role<select name="role" defaultValue="coach"><option value="coach">Coach</option><option value="admin">Admin</option></select></label>
        <button className="primary">Add</button>
      </form>
      <p className="quiet">Admin: {EXPLAIN.admin} Coach: {EXPLAIN.coach} No invitation is sent, so tell them the app’s address.</p>
      {removing && (
        <Confirm title={`Remove ${removing.name || removing.email}?`} action="Remove" onCancel={() => setRemoving(null)} onConfirm={() => {
          const { email } = removing
          setRemoving(null)
          void run(async () => (await import('./firebase')).removeMember(email), `Removed ${email}.`)
        }}>
          <p>They lose access now. The copy on their device is removed the next time it connects. Practices they recorded stay.</p>
        </Confirm>
      )}
    </section>
  )
}

function Recent({ repository, version }: { repository: DexiePracticeRepository; version: number }) {
  const { data } = useLoad(useCallback(async () => {
    void version // Reload when team changes arrive.
    const { timeOf } = await import('./firebase')
    return (await repository.db.bases.toArray())
      .filter((b) => b.updatedAt && b.updatedBy)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 10)
      .map((b) => ({
        key: b.key, by: b.updatedBy,
        at: timeOf(b.updatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
        what: b.key === 'roster' ? 'Roster and targets'
          : b.key === 'history' ? 'Excel history'
            : b.key === LINEUPS_KEY ? 'Lineups'
            : b.key === SET_NAMES_KEY ? 'Set call names'
            : isScoutingKey(b.key) ? (b.deleted ? 'Removed an opponent' : `Opponent, ${(b.data as ScoutingData).report.teamName}`)
            : b.deleted ? 'Discarded a practice'
              : `Practice, ${formatDate((b.data as PracticeData).practice.localDate)}`,
      }))
  }, [repository, version]))
  return (
    <section className="panel card">
      <h2>Last changes</h2>
      <ul className="recent">
        {data?.map((r) => <li key={r.key}><strong>{r.what}</strong><span>{r.by}</span><span className="quiet">{r.at}</span></li>)}
      </ul>
      {data?.length === 0 && <p className="quiet">Nothing yet.</p>}
    </section>
  )
}

export function TeamScreen({ repository }: { repository: DexiePracticeRepository }) {
  const team = useTeam()
  const [error, setError] = useState<string | null>(null)
  const { member } = team
  if (!member) {
    return (
      <Page title="Account" narrow>
        <section className="panel card">
          <h2>Not signed in</h2>
          <p>This roster and its practices stay on this device.</p>
          <button onClick={team.chooseSignIn}>Sign in to share with the team</button>
        </section>
      </Page>
    )
  }
  return (
    <Page title={member.role === 'admin' ? 'Admin' : 'Account'} narrow actions={member.role === 'admin' && <><a className="button" href="#/roster">Edit roster</a><a className="button" href="#/import">Import Excel</a></>}>
      {member.role === 'admin' && <><People me={member} /><Recent repository={repository} version={team.version} /></>}
      <section className="panel card">
        <h2>Your account</h2>
        <p>{member.email}, {ROLE_LABEL[member.role]}. {EXPLAIN[member.role]}</p>
        {error && <p className="alert" role="alert">{error}</p>}
        <p><a href="#/slides">My slideshow</a>, which only you can open.</p>
        <button onClick={() => team.signOut().catch((e: unknown) => setError(message(e)))}>Sign out</button>
        <p className="quiet">Signing out removes the team’s data from this device. It stays on the server.</p>
      </section>
    </Page>
  )
}
