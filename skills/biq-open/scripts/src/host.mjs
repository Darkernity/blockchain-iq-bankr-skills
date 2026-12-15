import { check } from './policy.mjs'
import { normalize } from './recipes.mjs'
import { run } from './run.mjs'

export function skillHost(skills) {
  return {
    slot: 'Bankr skills',
    bound: skills.length === 1 ? skills[0].bound : undefined,
    async execute(opts, deps, flags) {
      check(!flags.horizon, 'SOLANA_ONLY')
      const id = normalize(opts).id
      const skill = skills.find(s => s.bound.includes(id))
      check(skill, 'WRONG_SKILL')
      const wallet = async (...args) => (await import('../native/wallet.mjs')).wallet(...args)
      const card = await run(opts, {...deps, wallet})
      return { ...card, skill: skill.slug, files: 'COMPLETE' }
    }
  }
}
