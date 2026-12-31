import { initializeApp } from 'firebase/app'
import {
  browserLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator, getRedirectResult, GoogleAuthProvider,
  indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, signInWithCredential, signInWithRedirect, signOut,
} from 'firebase/auth'
import { joinSlides, MAX_PARTS } from '../slides/parts'
import {
  Bytes, collection, connectFirestoreEmulator, deleteDoc, doc, FirestoreError, getDoc, getDocs, getFirestore, orderBy, query,
  runTransaction, serverTimestamp, setDoc, Timestamp, where, writeBatch, type DocumentData,
} from 'firebase/firestore/lite'
import { FIREBASE_CONFIG } from './config'
import { AccessDenied, areaOf, Offline, type CloudDoc, type CloudStore, type Member, type Role } from './types'

/** Only the test build talks to the emulators. It is never deployed. */
const EMULATOR = import.meta.env.MODE === 'emulator'

const app = initializeApp(EMULATOR ? { ...FIREBASE_CONFIG, apiKey: 'test', projectId: 'demo-lfc' } : FIREBASE_CONFIG)
// No redirect helper here: it would load a Google script at start, which could stall on bad gym Wi-Fi.
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })
const db = getFirestore(app)
if (EMULATOR) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
}

const members = collection(db, 'teams/lfc/members')
const areas = { docs: collection(db, 'teams/lfc/docs'), plans: collection(db, 'teams/lfc/plans'), scouting: collection(db, 'teams/lfc/scouting'), names: collection(db, 'teams/lfc/names') }
const SIGNING_IN = 'lfc-signing-in'

/** Turns Firebase errors into ones the app explains, and never waits forever on a weak signal. */
async function call<T>(run: () => Promise<T>, wait = 25_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  let drop: (() => void) | undefined
  const late = new Promise<never>((_, reject) => {
    drop = () => reject(new Offline('No connection to the team server.'))
    timer = setTimeout(drop, wait)
    addEventListener('offline', drop)
  })
  try {
    return await Promise.race([run(), late])
  } catch (e) {
    const code = e instanceof FirestoreError ? e.code : ((e as { code?: string }).code ?? '')
    if (code === 'permission-denied' || code === 'unauthenticated') throw new AccessDenied('This account does not have access.')
    if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'auth/network-request-failed' || e instanceof TypeError) {
      throw new Offline('No connection to the team server.')
    }
    if (code === 'resource-exhausted') throw new Error('The free daily limit was reached. Syncing continues tomorrow.')
    throw e
  } finally {
    clearTimeout(timer)
    if (drop) removeEventListener('offline', drop)
  }
}

const myEmail = (): string => auth.currentUser?.email?.toLowerCase() ?? ''

/** Calls back with the signed-in email, or null. Works offline once someone has signed in. */
export function watchUser(run: (email: string | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => run(user?.email?.toLowerCase() ?? null))
}

export async function signIn(): Promise<void> {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  sessionStorage.setItem(SIGNING_IN, '1')
  await signInWithRedirect(auth, provider, browserPopupRedirectResolver)
}

/** Completes the trip back from Google. Does nothing unless one was started. */
export async function finishSignIn(): Promise<void> {
  if (!sessionStorage.getItem(SIGNING_IN)) return
  try {
    await getRedirectResult(auth, browserPopupRedirectResolver)
  } finally {
    sessionStorage.removeItem(SIGNING_IN)
  }
}

/** Test build only. The emulator accepts an unsigned token, which the real service refuses. */
export async function signInForTest(email: string): Promise<void> {
  if (!EMULATOR) return
  await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })))
}

export const leave = (): Promise<void> => signOut(auth)

const toMember = (email: string, d: DocumentData): Member => ({ email, name: String(d.name ?? ''), role: d.role as Role })

export async function myMembership(): Promise<Member | null> {
  const email = myEmail()
  const found = await call(() => getDoc(doc(members, email)))
  return found.exists() ? toMember(email, found.data()) : null
}

export async function listMembers(): Promise<Member[]> {
  const found = await call(() => getDocs(members))
  return found.docs.map((d) => toMember(d.id, d.data()))
}

export function saveMember({ email, name, role }: Member): Promise<void> {
  return call(() => setDoc(doc(members, email), { name, role, updatedBy: myEmail(), updatedAt: serverTimestamp() }))
}

export const removeMember = (email: string): Promise<void> => call(() => deleteDoc(doc(members, email)))

/** The page can open before the saved sign-in has loaded, so this waits to know whose slides to ask for. */
async function mySlides() {
  await auth.authStateReady()
  const email = myEmail()
  if (!email) throw new Error('Your sign-in has ended. Sign in again to open your slideshow.')
  return collection(db, 'teams/lfc/slides', email, 'parts')
}
/** A few megabytes can take a while on gym Wi-Fi. */
const SLIDES_WAIT = 120_000

export async function mySlideshow(): Promise<{ file: Uint8Array; savedAt: string } | null> {
  const mine = await mySlides()
  const { docs } = await call(() => getDocs(mine), SLIDES_WAIT)
  if (docs.length === 0) return null
  const parts = docs.sort((a, b) => a.id.localeCompare(b.id)).map((d) => d.data())
  return { file: joinSlides(parts.map((p) => (p.data as Bytes).toUint8Array())), savedAt: packTime(parts[0]!.updatedAt as Timestamp) }
}

/** Saved all at once, so two versions are never mixed. */
async function writeSlides(name: string, parts: readonly Uint8Array[]): Promise<void> {
  const mine = await mySlides()
  const batch = writeBatch(db)
  for (let i = 0; i < MAX_PARTS; i++) {
    const ref = doc(mine, String(i))
    if (parts[i]) batch.set(ref, { name: name.slice(0, 200), data: Bytes.fromUint8Array(parts[i]!), updatedAt: serverTimestamp() })
    else batch.delete(ref)
  }
  return call(() => batch.commit(), SLIDES_WAIT)
}
export const saveSlideshow = (name: string, parts: readonly Uint8Array[]): Promise<void> => writeSlides(name, parts)
export const removeSlideshow = (): Promise<void> => writeSlides('', [])

// Server times are finer than a millisecond, so they are kept whole and in a form that sorts.
const packTime = (t: Timestamp): string => `${String(t.seconds).padStart(12, '0')}.${String(t.nanoseconds).padStart(9, '0')}`
const unpackTime = (s: string): Timestamp => new Timestamp(Number(s.slice(0, 12)), Number(s.slice(13)))
export const timeOf = (packed: string): Date => unpackTime(packed).toDate()

const toDoc = (key: string, d: DocumentData): CloudDoc => ({
  key, version: d.version as number, updatedAt: packTime(d.updatedAt as Timestamp), updatedBy: String(d.updatedBy),
  deleted: d.deleted === true, data: d.data as unknown,
})

export const cloudStore: CloudStore = {
  async changedSince(time, area) {
    const found = await call(() =>
      getDocs(query(areas[area], ...(time ? [where('updatedAt', '>', unpackTime(time))] : []), orderBy('updatedAt'))),
    )
    return found.docs.map((d) => toDoc(d.id, d.data()))
  },
  async get(key) {
    const found = await call(() => getDoc(doc(areas[areaOf(key)], key)))
    return found.exists() ? toDoc(key, found.data()) : null
  },
  put(key, expected, deleted, data) {
    return call(() =>
      runTransaction(db, async (tx) => {
        const ref = doc(areas[areaOf(key)], key)
        const now = await tx.get(ref)
        if ((now.exists() ? (now.data().version as number) : 0) !== expected) return false
        tx.set(ref, { version: expected + 1, updatedAt: serverTimestamp(), updatedBy: myEmail(), deleted, data })
        return true
      }),
    )
  },
}
