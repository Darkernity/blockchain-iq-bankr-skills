import { readFileSync, lstatSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
export const hash = buf => createHash('sha256').update(buf).digest('hex')
export function verify(root, files) {
  const missing = [], changed = []
  if (!Object.keys(files).length) throw new Error('EMPTY_MANIFEST')
  for (const [path, expected] of Object.entries(files)) {
    let location = root
    try {
      for (const segment of path.split('/')) {
        location = join(location,segment)
        if (lstatSync(location).isSymbolicLink()) throw new Error()
      }
      if (hash(readFileSync(location)) !== expected) changed.push(path)
    } catch { missing.push(path) }
  }
  return { status: missing.length ? 'INCOMPLETE' : changed.length ? 'CHANGED' : 'COMPLETE', missing, changed }
}
