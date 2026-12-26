#!/usr/bin/env node
/**
 * verify-skill.mjs — prove `/zuhui` really reaches the composer's `/` menu.
 *
 * Two layers, because the failure modes differ:
 *
 *   1. **Wiring** (always runs). `apply(ctx)` must register four skills
 *      through the optional `skills` service, inside an effect so it is disposed
 *      with the plugin, and must not lose the registration when the service is
 *      absent at apply time.
 *   2. **The real registry** (pinned development dependency). Mounting the actual registry and round-tripping the
 *      definition is the only way to know the skill *loads*: the registry
 *      validates `source` and `content` when it reads the definition, so a menu
 *      entry that appears and then errors on use is the real risk. The registry
 *      also exports `isUserInvocable` / `isModelInvocable`, so "shows in the `/`
 *      menu" is asserted with the host's own predicate rather than a guess.
 *
 * Emits a JSON result; exits 0 only on full pass. `skipped` lists any check the
 * environment could not run — a skip is visible on purpose, never silent.
 */
import { access } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const rootDir = join(here, '..')

const checks = []
const skipped = []
const record = (role, ok, detail) => checks.push({ role, ok: ok === true, ...(ok === true ? {} : { detail }) })

const host = await import(pathToFileURL(join(rootDir, 'lib', 'index.js')).href)
const skill = await import(pathToFileURL(join(rootDir, 'lib', 'skill.js')).href)

/** Kebab-case rule the registry enforces on names. */
const SKILL_NAME_RULE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// ── 1. apply() wires the registration ───────────────────────────────────────
/**
 * A context that behaves like Cordis's, which is the point: Cordis installs a
 * get-trap where reading a service property it never injected **throws**
 * (`cannot get property "skills" without inject`), while `ctx.get(name)` is the
 * documented non-throwing accessor. A plain object carrying a `skills` field —
 * what this harness used first — passed while the real thing threw, so the trap
 * is reproduced here and a regression fails the suite.
 */
function makeCtx({ skills } = {}) {
  const state = { effects: 0, injected: undefined }
  const target = {
    tools: { register: () => {} },
    effect: (callback) => {
      state.effects += 1
      return callback()
    },
    inject: (keys, callback) => {
      state.injected = { keys, callback }
    },
    get: (name) => (name === 'skills' ? skills : undefined),
    logger: () => {},
  }
  const ctx = new Proxy(target, {
    get(object, property, receiver) {
      if (property === 'skills' && skills === undefined) {
        throw new Error('cannot get property "skills" without inject')
      }
      return Reflect.get(object, property, receiver)
    },
  })
  return { ctx, state }
}

const registered = []
const wired = makeCtx({
  skills: {
    register: (definition) => {
      registered.push(definition)
      return () => {}
    },
  },
})
host.apply(wired.ctx, undefined)
record('apply() registers four skills through the skills service', registered.length === 4, `got ${registered.length}`)
record('the registration is scoped to an effect (disposed with the plugin)', wired.state.effects > 0, `effects=${wired.state.effects}`)

const definition = registered[0] ?? {}
record('skill name is the kebab-case /zuhui', definition.name === 'zuhui' && SKILL_NAME_RULE.test(String(definition.name)), String(definition.name))
record('skill description is non-empty', typeof definition.description === 'string' && definition.description.length > 0)
record('skill content is non-empty', typeof definition.content === 'string' && definition.content.length > 0)
record('skill source is a non-empty string', typeof definition.source === 'string' && definition.source.length > 0, String(definition.source))
record(
  'skill is both user- and model-invocable',
  definition.invocation?.userInvocable === true && definition.invocation?.modelInvocable === true,
  JSON.stringify(definition.invocation),
)
// The body's whole job is to route the message into the tool instead of letting
// the model answer the topic itself; without the tool name it cannot do that.
record(
  'skill content routes the request into the zuhui tool',
  typeof definition.content === 'string' && definition.content.includes('zuhui') && /topic/.test(definition.content),
)
record(
  'skill content forbids answering the topic directly',
  typeof definition.content === 'string' && definition.content.includes('不要自己先回答'),
)
record(
  'no provider field (the registry stamps its reserved runtime provider)',
  definition.provider === undefined,
  String(definition.provider),
)

// A deployment with no skill registry must still load and defer, not throw.
// This is the case that used to crash: the property trap throws, so any code
// path that touches `ctx.skills` before `ctx.get` takes the plugin down with it.
const deferred = makeCtx({})
let deferredThrew
try {
  host.apply(deferred.ctx, undefined)
} catch (error) {
  deferredThrew = error
}
record('apply() does not throw without a skills service', deferredThrew === undefined, String(deferredThrew?.message ?? ''))
record(
  'a missing registry defers the registration instead of dropping it',
  deferred.state.injected !== undefined && deferred.state.injected.keys.includes('skills'),
  JSON.stringify(deferred.state.injected?.keys),
)
if (deferred.state.injected !== undefined) {
  const laterRegistered = []
  const laterCtx = makeCtx({
    skills: {
      register: (value) => {
        laterRegistered.push(value)
        return () => {}
      },
    },
  })
  deferred.state.injected.callback(laterCtx.ctx)
  record('the deferred registration lands once the registry appears', laterRegistered.length === 4, `got ${laterRegistered.length}`)
}

// ── 2. The real registry round-trip ─────────────────────────────────────────
const app = process.env.DSH_DESKTOP_APP
const candidateRoots = (app ? [app, join(app, 'dsh'), join(app, 'resources/app'), join(app, 'resources/app/dsh')] : [rootDir])
  .map(root => join(root, 'node_modules', '@deepseek-ai'))

let packageRoot
for (const candidate of candidateRoots) {
  try {
    await access(join(candidate, 'dsh-skill', 'lib', 'index.js'))
    await access(join(candidate, 'cordis', 'lib', 'index.js'))
    packageRoot = candidate
    break
  } catch {
    /* try the next candidate */
  }
}

if (packageRoot === undefined) {
  record('real skill registry available', false, 'Install dev dependencies or check DSH_DESKTOP_APP')
} else {
  try {
    const cordis = await import(pathToFileURL(join(packageRoot, 'cordis', 'lib', 'index.js')).href)
    const skillMod = await import(pathToFileURL(join(packageRoot, 'dsh-skill', 'lib', 'index.js')).href)

    const ctx = new cordis.Context()
    const fiber = ctx.plugin(skillMod.default ?? skillMod.SkillRegistry)
    if (fiber !== undefined && typeof fiber.then === 'function') await fiber
    await new Promise((resolve) => setTimeout(resolve, 20))

    const skills = ctx.get('skills')
    record('the deployment exposes a skills service', skills !== undefined)
    if (skills !== undefined) {
      // Register through `apply()`, the path the host actually takes, then give
      // the deferred branch a chance to settle before reading the catalog.
      const lines = []
      host.apply(ctx, undefined)
      const immediate = skill.registerZuhuiSkill(ctx, (line) => lines.push(line))
      for (let attempt = 0; attempt < 5; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 10))
      const listed = await skills.list({ cwd: process.cwd() })
      for (const [name,mode] of skill.ENTRIES) {
        const loaded=await skills.get(name,{cwd:process.cwd()})
        record(name+' registered with mode '+mode,listed.some(x=>x.name===name)&&loaded?.content.includes(mode?'mode='+mode:'默认省略 mode'))
      }
      const summary = listed.find((entry) => entry.name === 'zuhui')
      record(
        'the real registry lists /zuhui',
        summary !== undefined,
        `listed=[${listed.map((entry) => entry.name).join(',')}] (immediate=${immediate}) trace=[${lines.join(' | ')}]`,
      )
      if (summary !== undefined) {
        // The host's own predicates, not a re-implementation of them.
        record('the / menu would include it (userInvocable)', skillMod.isUserInvocable(summary) === true)
        record('the model catalogue would include it (modelInvocable)', skillMod.isModelInvocable(summary) === true)
        record('the menu shows the shipped description', summary.description === skill.SKILLS[0].description)
      }
      const loaded = await skills.get('zuhui', { cwd: process.cwd() })
      record(
        'the real registry loads the definition (validates source + content)',
        loaded !== undefined && typeof loaded.content === 'string',
        loaded === undefined ? 'get() returned undefined' : 'content missing',
      )
      record('the loaded body is the shipped content', loaded?.content === skill.SKILLS[0].content)
      record('the registry stamps the runtime provider', loaded?.provider === 'runtime', String(loaded?.provider))
    }
  } catch (error) {
    record('the real skill registry round-trip runs', false, String(error && error.stack ? error.stack.split('\n')[0] : error))
  }
}

const failures = checks.filter((check) => check.ok !== true)
const allPass = failures.length === 0
console.log(JSON.stringify({ allPass, checks, failures, skipped }, null, 2))
process.exit(allPass ? 0 : 1)
