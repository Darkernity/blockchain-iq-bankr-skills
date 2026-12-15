import { readFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verify } from './verify.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const manifest = JSON.parse(readFileSync(join(root,'manifest.json')))
const slug = process.argv[2]
const prefix = 'skills/' + slug + '/'
if (!manifest[prefix+'SKILL.md'] || verify(root,manifest).status !== 'COMPLETE') throw new Error('INCOMPLETE_OR_UNKNOWN')
const dest = join(process.cwd(),slug)
mkdirSync(dest)
for (const file of Object.keys(manifest).filter(f => f.startsWith(prefix))) {
  const out = join(dest,file.slice(prefix.length))
  mkdirSync(dirname(out),{recursive:true})
  copyFileSync(join(root,file),out)
}
console.log(dest)
