import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { Bytes, deleteDoc, doc, getDoc, getDocs, collection, serverTimestamp, setDoc, setLogLevel } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment
const ADMIN = 'admin@test.example'
const COACH = 'coach@test.example'
const OTHER = 'other@test.example'

const as = (email: string, token: object = {}) =>
  env.authenticatedContext(email, { email, email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...token } as never).firestore()
const DOCS = 'teams/lfc/docs'
const MEMBERS = 'teams/lfc/members'
const save = (email: string, key: string, over: object = {}) =>
  setDoc(doc(as(email), DOCS, key), { version: 1, updatedAt: serverTimestamp(), updatedBy: email, deleted: false, data: {}, ...over })
const practice = (id: string, status = 'draft') => ({ data: { practice: { id, status } } })
const person = (email: string, id: string, over: object = {}) =>
  setDoc(doc(as(email), MEMBERS, id), { name: 'New', role: 'coach', updatedBy: email, updatedAt: serverTimestamp(), ...over })

beforeAll(async () => {
  setLogLevel('silent')
  env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { rules: readFileSync('../firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } })
})
afterAll(() => env.cleanup())
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore()
    await setDoc(doc(db, MEMBERS, ADMIN), { name: 'A', role: 'admin' })
    await setDoc(doc(db, MEMBERS, COACH), { name: 'C', role: 'coach' })
    await setDoc(doc(db, DOCS, 'roster'), { version: 1, deleted: false, data: {} })
    await setDoc(doc(db, DOCS, 'practice-p1'), { version: 1, deleted: false, ...practice('p1') })
    await setDoc(doc(db, DOCS, 'practice-p2'), { version: 1, deleted: false, ...practice('p2', 'finished') })
  })
})

describe('reading', () => {
  it('lets staff read', async () => {
    for (const e of [ADMIN, COACH]) {
      await assertSucceeds(getDocs(collection(as(e), DOCS)))
      await assertSucceeds(getDoc(doc(as(e), DOCS, 'roster')))
    }
  })
  it('shows nothing to anyone else', async () => {
    const outside = [
      env.unauthenticatedContext().firestore(), as(OTHER),
      as(ADMIN, { email_verified: false }), as(ADMIN, { firebase: { sign_in_provider: 'password' } }),
    ]
    for (const db of outside) {
      await assertFails(getDocs(collection(db, DOCS)))
      await assertFails(getDoc(doc(db, DOCS, 'roster')))
      await assertFails(getDocs(collection(db, MEMBERS)))
      await assertFails(getDoc(doc(db, 'teams/other/docs/roster')))
    }
  })
  it('matches a Google address whatever its capitals', async () => {
    await assertSucceeds(getDoc(doc(as('Coach@Test.example'), DOCS, 'roster')))
  })
  it('tells people only about their own membership', async () => {
    await assertSucceeds(getDoc(doc(as(OTHER), MEMBERS, OTHER)))
    await assertSucceeds(getDoc(doc(as(COACH), MEMBERS, COACH)))
    await assertFails(getDoc(doc(as(COACH), MEMBERS, ADMIN)))
    await assertFails(getDocs(collection(as(COACH), MEMBERS)))
    await assertSucceeds(getDocs(collection(as(ADMIN), MEMBERS)))
  })
})

describe('saving', () => {
  it('lets coaches save practices only', async () => {
    await assertSucceeds(save(COACH, 'practice-n', practice('n')))
    await assertSucceeds(save(COACH, 'practice-p1', { version: 2, ...practice('p1') }))
    await assertFails(save(COACH, 'roster', { version: 2 }))
    await assertFails(save(COACH, 'history'))
    await assertSucceeds(save(ADMIN, 'roster', { version: 2 }))
    await assertSucceeds(save(ADMIN, 'history'))
  })
  it('refuses stale, forged or malformed saves', async () => {
    await assertFails(save(COACH, 'practice-p1', { version: 1, ...practice('p1') }))
    await assertFails(save(COACH, 'practice-p1', { version: 3, ...practice('p1') }))
    await assertFails(save(COACH, 'practice-n', { version: 2, ...practice('n') }))
    await assertFails(save(COACH, 'practice-n', { ...practice('n'), updatedBy: ADMIN }))
    await assertFails(save(COACH, 'practice-n', { ...practice('n'), updatedAt: new Date(0) }))
    await assertFails(save(COACH, 'practice-n', { ...practice('n'), extra: 1 }))
    await assertFails(save(COACH, 'practice-n', practice('other')))
    await assertFails(save(ADMIN, 'something-else'))
    await assertFails(save(OTHER, 'practice-n', practice('n')))
  })
  it('discards drafts, but only an admin deletes finished practices', async () => {
    await assertSucceeds(save(COACH, 'practice-p1', { version: 2, deleted: true, data: null }))
    await assertFails(save(COACH, 'practice-p2', { version: 2, deleted: true, data: null }))
    await assertFails(save(OTHER, 'practice-p2', { version: 2, deleted: true, data: null }))
    await assertFails(save(ADMIN, 'practice-p2', { version: 3, deleted: true, data: null }))
    await assertSucceeds(save(ADMIN, 'practice-p2', { version: 2, deleted: true, data: null }))
    await assertFails(save(ADMIN, 'roster', { version: 2, deleted: true, data: null }))
    await assertFails(deleteDoc(doc(as(ADMIN), DOCS, 'practice-p1')))
  })
})

describe('lineups', () => {
  const PLANS = 'teams/lfc/plans'
  const plan = (email: string, over: object = {}, key = 'lineups') =>
    setDoc(doc(as(email), PLANS, key), { version: 1, updatedAt: serverTimestamp(), updatedBy: email, deleted: false, data: { lineups: [], availability: [] }, ...over })
  it('lets every coach read and save them, but still not the roster', async () => {
    await assertSucceeds(plan(COACH))
    await assertSucceeds(plan(ADMIN, { version: 2 }))
    await assertSucceeds(getDocs(collection(as(COACH), PLANS)))
    await assertFails(save(COACH, 'roster', { version: 2 }))
  })
  it('refuses outsiders, stale saves, other documents and deletion', async () => {
    await assertFails(plan(OTHER))
    await assertFails(getDocs(collection(as(OTHER), PLANS)))
    await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(), PLANS)))
    await assertFails(plan(COACH, {}, 'other'))
    await assertFails(plan(COACH, { updatedBy: ADMIN }))
    await assertFails(plan(COACH, { deleted: true, data: null }))
    await assertFails(plan(COACH, { data: { lineups: [], availability: [], notes: 'x' } }))
    await assertSucceeds(plan(COACH))
    await assertFails(plan(COACH))
    await assertFails(plan(COACH, { version: 3 }))
    await assertFails(deleteDoc(doc(as(ADMIN), PLANS, 'lineups')))
  })
})

describe('scouting', () => {
  const SCOUTING = 'teams/lfc/scouting'
  const KEY = 'scout-northside-college'
  const scout = (email: string, over: object = {}, key = KEY) =>
    setDoc(doc(as(email), SCOUTING, key), { version: 1, updatedAt: serverTimestamp(), updatedBy: email, deleted: false, data: { report: { id: key }, shots: 'x' }, ...over })
  it('lets every coach read, add and update, but only an admin remove', async () => {
    await assertSucceeds(scout(COACH))
    await assertSucceeds(scout(ADMIN, { version: 2 }))
    await assertSucceeds(getDocs(collection(as(COACH), SCOUTING)))
    await assertFails(scout(COACH, { version: 3, deleted: true, data: null }))
    await assertSucceeds(scout(ADMIN, { version: 3, deleted: true, data: null }))
    await assertSucceeds(scout(COACH, { version: 4 })) // The college is imported again.
    await assertFails(deleteDoc(doc(as(ADMIN), SCOUTING, KEY)))
  })
  it('refuses outsiders and stale, forged or malformed saves', async () => {
    await assertFails(scout(OTHER))
    await assertFails(getDocs(collection(as(OTHER), SCOUTING)))
    await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(), SCOUTING)))
    await assertFails(scout(COACH, {}, 'roster'))
    await assertFails(scout(COACH, { updatedBy: ADMIN }))
    await assertFails(scout(COACH, { data: { report: { id: 'scout-other' }, shots: 'x' } }))
    await assertFails(scout(COACH, { data: { report: { id: KEY }, shots: 'x', extra: 1 } }))
    await assertSucceeds(scout(COACH))
    await assertFails(scout(COACH))
    await assertFails(scout(COACH, { version: 3 }))
  })
})

describe('set call names', () => {
  const NAMES = 'teams/lfc/names'
  const rename = (email: string, over: object = {}, key = 'setnames') =>
    setDoc(doc(as(email), NAMES, key), { version: 1, updatedAt: serverTimestamp(), updatedBy: email, deleted: false, data: { names: [] }, ...over })
  it('lets every coach read and change them', async () => {
    await assertSucceeds(rename(COACH))
    await assertSucceeds(rename(ADMIN, { version: 2 }))
    await assertSucceeds(getDocs(collection(as(COACH), NAMES)))
  })
  it('refuses outsiders, stale or malformed saves, and deletion', async () => {
    await assertFails(rename(OTHER))
    await assertFails(getDocs(collection(as(OTHER), NAMES)))
    await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(), NAMES)))
    await assertFails(rename(COACH, {}, 'other'))
    await assertFails(rename(COACH, { updatedBy: ADMIN }))
    await assertFails(rename(COACH, { deleted: true, data: null }))
    await assertFails(rename(COACH, { data: { names: 'x' } }))
    await assertFails(rename(COACH, { data: { names: [], extra: 1 } }))
    await assertSucceeds(rename(COACH))
    await assertFails(rename(COACH))
    await assertFails(rename(COACH, { version: 3 }))
    await assertFails(deleteDoc(doc(as(ADMIN), NAMES, 'setnames')))
  })
})

describe('personal slideshow', () => {
  const part = (email: string, owner: string, over: object = {}, n = '0') =>
    setDoc(doc(as(email), 'teams/lfc/slides', owner, 'parts', n), { name: 'a.pdf', data: Bytes.fromUint8Array(new Uint8Array(3)), updatedAt: serverTimestamp(), ...over })
  const read = (email: string, owner: string) => getDocs(collection(as(email), 'teams/lfc/slides', owner, 'parts'))
  it('belongs to one person, and even an admin cannot open it', async () => {
    await assertSucceeds(part(COACH, COACH))
    await assertSucceeds(read(COACH, COACH))
    await assertFails(read(ADMIN, COACH))
    await assertFails(getDoc(doc(as(ADMIN), 'teams/lfc/slides', COACH, 'parts', '0')))
    await assertFails(part(ADMIN, COACH))
    await assertFails(deleteDoc(doc(as(ADMIN), 'teams/lfc/slides', COACH, 'parts', '0')))
    await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(), 'teams/lfc/slides', COACH, 'parts')))
    await assertSucceeds(deleteDoc(doc(as(COACH), 'teams/lfc/slides', COACH, 'parts', '0')))
  })
  it('refuses people outside the staff and malformed pieces', async () => {
    await assertFails(part(OTHER, OTHER))
    await assertFails(read(OTHER, OTHER))
    await assertFails(part(COACH, COACH, {}, '6'))
    await assertFails(part(COACH, COACH, { data: 'text' }))
    await assertFails(part(COACH, COACH, { extra: 1 }))
    await assertFails(part(COACH, COACH, { data: Bytes.fromUint8Array(new Uint8Array(900_001)) }))
    await assertSucceeds(part(COACH, COACH, { data: Bytes.fromUint8Array(new Uint8Array(900_000)) }))
  })
})

describe('people', () => {
  it('lets admins add, change and remove others', async () => {
    await assertSucceeds(person(ADMIN, OTHER))
    await assertSucceeds(person(ADMIN, OTHER, { role: 'admin' }))
    await assertSucceeds(deleteDoc(doc(as(ADMIN), MEMBERS, OTHER)))
  })
  it('never lets an admin lock themselves out', async () => {
    await assertFails(person(ADMIN, ADMIN))
    await assertFails(deleteDoc(doc(as(ADMIN), MEMBERS, ADMIN)))
  })
  it('never lets anyone else change people', async () => {
    for (const e of [COACH, OTHER]) {
      await assertFails(person(e, e, { role: 'admin' }))
      await assertFails(person(e, 'x@test.example'))
      await assertFails(deleteDoc(doc(as(e), MEMBERS, ADMIN)))
    }
  })
  it('refuses unusable entries', async () => {
    await assertFails(person(ADMIN, 'Upper@test.example'))
    await assertFails(person(ADMIN, 'not-an-email'))
    await assertFails(person(ADMIN, OTHER, { role: 'owner' }))
  })
})
