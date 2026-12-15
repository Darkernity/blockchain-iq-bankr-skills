import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { verify } from './tools/verify.mjs'

const root = fileURLToPath(new URL('.',import.meta.url))
const load = name => JSON.parse(readFileSync(root + name,'utf8'))
let audit
try {
  const manifest = load('manifest.json')
  if (Object.keys(manifest).filter(x => x.endsWith('/SKILL.md')).length !== 6) throw new Error()
  audit = verify(root,manifest)
} catch { audit = {status:'INCOMPLETE',missing:['manifest.json']} }
if (audit.status !== 'COMPLETE' || process.argv[2] === '--check') {
  console.log(JSON.stringify(audit))
  if (audit.status !== 'COMPLETE') process.exitCode = 1
} else {
  const { main } = await import('./src/cli.mjs')
  const { skillHost } = await import('./src/host.mjs')
  await main(skillHost(load('tools/recipes.json')))
}
