import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, readFileSync, mkdtempSync, renameSync, appendFileSync, symlinkSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Worker } from 'node:worker_threads'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { verify } from '../tools/verify.mjs'

const read = file => JSON.parse(readFileSync(file))
const manifest = read('manifest.json')
const groups = read('tools/recipes.json')
const isolated = () => {
  const folder=join(mkdtempSync(join(tmpdir(),'skill-')),'biq-controls')
  cpSync('skills/biq-controls',folder,{recursive:true})
  return folder
}
async function launch(entry,...args) {
  const worker = new Worker(resolve(entry), {env:{},argv:args,stdout:true})
  let output = ''
  worker.stdout.on('data', data=>{output+=data})
  const [exit] = await once(worker,'exit')
  return {exit,card:JSON.parse(output)}
}
test('every reviewed Bankr file is intact and within documented resource limits', async () => {
  assert.equal(verify('.',manifest).status,'COMPLETE')
  assert.equal(groups.length,6)
  for(const {slug} of groups) {
    for (const file of ['package.json','package-lock.json']) {
      const path = 'skills/' + slug + '/scripts/native/' + file
      assert.ok(manifest[path], path)
      assert.deepEqual(read(path), read('native/' + file))
    }
    const sizes=Object.keys(manifest).filter(p=>p.startsWith('skills/'+slug+'/')).map(path=>{
      const size=statSync(path).size
      assert.ok(size<(path.includes('references/')?100000:2000000))
      return size
    })
    assert.ok(sizes.length>=6 && sizes.reduce((a,b)=>a+b,0)<5000000)
  }
})
test('all six launchers pin the same transport as the root and reject edits before loading it', async () => {
  const path = 'src/transport.mjs'
  assert.ok(manifest[path])
  for (const {slug} of groups) {
    const prefix = 'skills/' + slug + '/scripts/'
    assert.equal(manifest[prefix + path], manifest[path])
    const {exit, card} = await launch(prefix + 'run.mjs', '--check')
    assert.equal(exit, 0)
    assert.equal(card.status, 'COMPLETE')
  }
  const dir = isolated()
  appendFileSync(join(dir, 'scripts', path), '\n')
  const {exit, card} = await launch(join(dir, 'scripts/run.mjs'), '--check')
  assert.equal(exit, 1)
  assert.deepEqual(card.changed, ['scripts/' + path])
})
test('each skill declares its own name, trigger, references, scripts and matching catalog', async () => {
  for(const {slug} of groups) {
    const path='skills/'+slug+'/'
    const md=readFileSync(path+'SKILL.md','utf8')
    assert.ok(md.startsWith('---\nname: '+slug+'\ndescription: '))
    assert.match(md,/references\/workflow\.md/)
    assert.match(md,/scripts\/run\.mjs/)
    const c=read(path+'catalog.json')
    assert.equal(c.slug,slug)
    assert.equal(c.schemaVersion,1)
    assert.ok(c.install.command.includes(slug) && c.demo.code && c.setup.length && c.provider)
  }
})
test('all six isolated entry points run their own recipe without a key', async () => {
  for(const {slug,bound,prompt} of groups) {
    const {exit,card}=await launch('skills/'+slug+'/scripts/run.mjs','--capture','--json')
    assert.equal(exit,0)
    assert.equal(card.skill,slug)
    assert.ok(bound.includes(card.task.id))
    assert.equal(card.spentAtomic,'0')
    const example=await launch('skills/'+slug+'/scripts/run.mjs','--capture','--json','--task',prompt)
    assert.equal(example.exit,0,slug)
    assert.equal(example.card.skill,slug)
    assert.ok(bound.includes(example.card.task.id))
    assert.equal(manifest['skills/'+slug+'/scripts/src/recipes.mjs'],manifest['src/recipes.mjs'])
  }
})
test('a standalone skill works with no sibling repository', async () => {
  const {card}=await launch(join(isolated(),'scripts/run.mjs'),'--capture','--json','--recipe','state')
  assert.equal(card.selected.id,'stablecoins')
})
test('wrong recipe cannot cross a skill boundary', async () => {
  const {exit,card}=await launch('skills/biq-controls/scripts/run.mjs','--capture','--recipe','open')
  assert.equal(exit,1)
  assert.equal(card.code,'WRONG_SKILL')
})
test('skipped script is named before network or native module import', async () => {
  const dir=isolated()
  const missing=join(dir,'scripts/src/protocol.mjs')
  renameSync(missing,missing+'.moved')
  const {exit,card}=await launch(join(dir,'scripts/run.mjs'))
  assert.equal(exit,1)
  assert.equal(card.status,'INCOMPLETE')
  assert.deepEqual(card.missing,['scripts/src/protocol.mjs'])
})
test('a truncated instruction or swapped launcher blocks the package', async () => {
  const dir=isolated()
  appendFileSync(join(dir,'SKILL.md'),'changed')
  const {card}=await launch(join(dir,'scripts/run.mjs'),'--check')
  assert.deepEqual(card.changed,['SKILL.md'])
  const script='skills/biq-controls/scripts/run.mjs'
  assert.equal(verify('.',{[script]:'invalid'}).status,'CHANGED')
})
test('symlink substitution fails even for byte-identical content', async () => {
  const dir=isolated(), name=join(dir,'catalog.json')
  renameSync(name,name+'.real')
  symlinkSync(name+'.real',name)
  assert.equal((await launch(join(dir,'scripts/run.mjs'),'--check')).card.status,'INCOMPLETE')
})
