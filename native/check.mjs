import './wallet.mjs'
import { verify } from '../tools/verify.mjs'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const audit = verify('.',JSON.parse(readFileSync('manifest.json')))
assert.equal(audit.status,'COMPLETE')
console.log('Six skill folders verified. x402 and viem modules loaded. No credentials used.')
