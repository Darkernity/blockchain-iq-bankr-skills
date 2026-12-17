import test from 'node:test'
import assert from 'node:assert/strict'
import { archive, quotes, simulate, parse } from '../inspect.mjs'

test('the historical Bankr purchase was an open brief and cannot prove pause status', () => {
  const out = archive(Date.parse('2026-12-16T00:00:00Z'))
  assert.equal(out.mode, 'HISTORICAL')
  assert.equal(out.skill, 'biq-open')
  assert.equal(out.resource, 'brief')
  assert.equal(out.network, 'Base')
  assert.equal(out.atObservation, 'REVIEW')
  assert.equal(out.untimedHigh, 1)
  assert.equal(out.payment, 'SETTLED')
  assert.equal(out.spentAtomic, '10000')
  assert.equal(out.newSpendAtomic, '0')
  assert.equal(out.reuseNow, 'EXPIRED')
  assert.equal(out.currentText, null)
  assert.equal(out.paused, undefined)
  assert.throws(() => archive(0))
})

test('equal catalog prices buy different evidence, neither quote contains an answer', () => {
  const both = quotes()
  assert.equal(both.mode, 'QUOTE ONLY')
  assert.equal(both.newSpendAtomic, '0')
  assert.deepEqual(both.choices, [
    { recipe: 'controls', resource: 'stablecoin-events', atomic: '20000', requiredField: 'data.changes[].tx' },
    { recipe: 'state', resource: 'stablecoins', atomic: '20000', requiredField: 'data.tokens[].paused' }
  ])
  assert.deepEqual(quotes('state').choices, [both.choices[1]])
  assert.equal(quotes('state').changesShown, undefined)
})

test('simulated empty page has incomplete coverage, keeps REVIEW and buys no second page', () => {
  const row = simulate()
  assert.equal(row.mode, 'SIMULATED')
  assert.equal(row.changesShown, 0)
  assert.equal(row.recordsOnPage, 0)
  assert.equal(row.gaps, 1)
  assert.equal(row.morePages, true)
  assert.equal(row.incomplete, true)
  assert.equal(row.status, 'REVIEW')
  assert.equal(row.additionalPurchases, 0)
  assert.equal(row.newSpendAtomic, '0')
  assert.doesNotMatch(JSON.stringify(row), /SETTLED|transaction|receipt|paused/)
})

test('inspect limits simulation to the log and refuses mixed modes', () => {
  assert.equal(parse(['--quote', '--recipe', 'state']).recipe, 'state')
  for (const args of [['--archive', '--quote'], ['--archive', '--recipe', 'controls'], ['--pay'],
    ['--simulate', '--recipe', 'state'], ['--quote', '--recipe', 'open'], ['--quote', '--quote']])
    assert.throws(() => parse(args))
})
