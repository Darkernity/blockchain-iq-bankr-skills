import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { review } from './review.mjs'
import { quote } from './src/recipes.mjs'
import { catalogUrl, check, rail, sameAddress, units } from './src/policy.mjs'
import { txID } from './src/protocol.mjs'

const read = file => JSON.parse(readFileSync(new URL('./evidence/' + file, import.meta.url)))
const help = `node inspect.mjs [--archive] | --quote [--recipe controls|state] | --simulate --recipe controls
One historical open card, captured prices or a simulated log. No wallet or cloud access.`

export function archive(now = Date.now()) {
  const card = read('settled-payment.json')
  const r = card.receipt
  check(card.slot === 'Bankr skills' && card.transport === 'BIQ HTTPS' && card.skill === 'biq-open' &&
    card.files === 'COMPLETE' && card.task.id === 'open' && card.source === catalogUrl + '/brief' &&
    r.source === card.source && r.status === 'SETTLED' && r.http === 200 && txID(r.transaction) &&
    r.explorer === rail.explorer + r.transaction && r.network === rail.network &&
    sameAddress(r.asset, rail.asset) && sameAddress(r.payTo, rail.payTo) &&
    r.authorizedAtomic === r.spentAtomic && r.spentAtomic === card.spentAtomic &&
    units(card.spentAtomic) > 0n && units(card.spentAtomic) <= 10000n, 'INVALID_ARCHIVE')
  const observed = review(card, Date.parse(card.checkedAt))
  check(observed.usable && now >= Date.parse(card.checkedAt), 'INVALID_ARCHIVE')
  return { mode: 'HISTORICAL', skill: card.skill, resource: 'brief', network: rail.name,
    payment: r.status, spentAtomic: card.spentAtomic, newSpendAtomic: '0', atObservation: observed.status,
    checkedAt: card.checkedAt, cutoffExclusive: card.expiresAt, reuseNow: review(card, now).status,
    flags: observed.data.flags.length, untimedHigh: observed.data.events.filter(e => e.importance === 3 && !e.at).length,
    currentText: null }
}

export function quotes(recipe) {
  const catalog = read('catalog.json')
  const fields = { controls: 'data.changes[].tx', state: 'data.tokens[].paused' }
  const choices = (recipe === undefined ? Object.keys(fields) : [recipe]).map(id => {
    check(Object.hasOwn(fields, id), 'INVALID_RECIPE')
    const { selected } = quote(catalog, { recipe: id }, Date.parse(catalog.evidence.retrievedUTC))
    return { recipe: id, resource: selected.id, atomic: selected.atomic, requiredField: fields[id] }
  })
  return { mode: 'QUOTE ONLY', capture: catalog.evidence.retrievedUTC, choices, newSpendAtomic: '0' }
}

export function simulate() {
  const { before } = read('walkthrough.json').simulationOnly
  check(before.task.id === 'controls' && before.receipt.status === 'SIMULATION_ONLY' &&
    !before.receipt.transaction, 'INVALID_FIXTURE')
  const { data, status } = review(before, Date.parse(before.checkedAt))
  return { mode: 'SIMULATED', recipe: before.task.id, status, checkedAt: before.checkedAt,
    changesShown: data.changes.length, recordsOnPage: data.pageCount, gaps: data.gaps,
    morePages: data.morePages, incomplete: data.gaps > 0 || data.morePages,
    additionalPurchases: 0, newSpendAtomic: '0' }
}

export function parse(args) {
  const { values: v, tokens } = parseArgs({ args, tokens: true, options: {
    archive: { type: 'boolean' }, quote: { type: 'boolean' }, simulate: { type: 'boolean' },
    recipe: { type: 'string' }, help: { type: 'boolean' }
  } })
  check(tokens.length === Object.keys(v).length &&
    [v.archive, v.simulate, v.quote, v.help].filter(Boolean).length <= 1, 'INVALID_ARGUMENTS')
  if (v.simulate) check(v.recipe === 'controls', 'LOG_ONLY')
  else if ('recipe' in v) check(v.quote && ['controls', 'state'].includes(v.recipe), 'INVALID_ARGUMENTS')
  return v
}

function main() {
  let args
  try { args = parse(process.argv.slice(2)) }
  catch { console.error('INVALID_ARGUMENTS'); process.exitCode = 2; return }
  if (args.help) return console.log(help)
  try {
    const result = args.simulate ? simulate() : args.quote ? quotes(args.recipe) : archive()
    console.log(JSON.stringify(result, null, 2))
  } catch { console.error('INVALID_EVIDENCE'); process.exitCode = 1 }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
