// Publishes firestore.rules. Run after the rule tests pass:
//   GOOGLE_TOKEN=$(gcloud auth print-access-token --configuration=volleyball) node scripts/publish-rules.mjs
import { readFileSync } from 'node:fs'

const PROJECT = 'lfc-volleyball-stats'
const base = `https://firebaserules.googleapis.com/v1/projects/${PROJECT}`
const content = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8')
const call = async (method, path, body) => {
  const res = await fetch(`${base}/${path}`, {
    method, body: JSON.stringify(body),
    headers: { Authorization: `Bearer ${process.env.GOOGLE_TOKEN}`, 'x-goog-user-project': PROJECT, 'Content-Type': 'application/json' },
  })
  return { ok: res.ok, status: res.status, json: await res.json() }
}
const made = await call('POST', 'rulesets', { source: { files: [{ name: 'firestore.rules', content }] } })
if (!made.ok) throw new Error(JSON.stringify(made.json))
const release = { name: `projects/${PROJECT}/releases/cloud.firestore`, rulesetName: made.json.name }
let done = await call('PATCH', 'releases/cloud.firestore', { release })
if (done.status === 404) done = await call('POST', 'releases', release)
if (!done.ok) throw new Error(JSON.stringify(done.json))
console.log('Published', made.json.name.split('/').pop())
