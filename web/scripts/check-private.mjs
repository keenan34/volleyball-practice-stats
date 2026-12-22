// Fails if private data could be published. Checks tracked files and the built app.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
const dist = fileURLToPath(new URL('../dist', import.meta.url))
const built = existsSync(dist) ? readdirSync(dist, { recursive: true }).map(String) : []

const banned = [
  /\.(xls\w*|ods|csv|tsv|dvw|mp4|mov|sqlite|db)$/i,
  /(^|[\\/])(private|exports|backups)[\\/](?!.*\.tsx?$)/i,
  /backup.*\.json$/i,
  /(^|[\\/])\.env/i,
  /(service-account|credentials).*\.json$/i,
]
const bad = [...tracked, ...built].filter((f) => banned.some((rule) => rule.test(f)))
if (bad.length > 0) {
  console.error('Private or data files must not be published:\n' + bad.map((f) => `  ${f}`).join('\n'))
  process.exit(1)
}
console.log(`Private-file check passed (${tracked.length} tracked, ${built.length} built).`)
