#!/usr/bin/env node
/**
 * verify-client.mjs — offline verification of the browser half.
 *
 * The client half is the half that can silently do nothing: a wrong row key
 * registers a page onto a row that does not exist, and a wrong path is refused
 * by the host write. Neither shows up in a syntax check, so this script loads
 * `lib/client.js` through a stand-in for the DSH client module system and
 * asserts the real contract:
 *
 *   1. the envelope registers exactly the package name and requires only the
 *      modules the client runtime serves;
 *   2. `apply(ctx)` contributes one `plugins.row.config` entry keyed
 *      `<bundle>#<rowId>` (`zuhui-plugin#zuhui`) with both dictionaries;
 *   3. the pure conversion rules behave (drafts → ops, clears → unsets only
 *      when the user layer carries the path, an unparseable draft blocking);
 *   4. every path this half can write is exactly a `volatile` leaf of the host
 *      `Config` — drift between the halves is the failure this catches.
 *
 * `react` and the ui-primitives package are stubbed: the plugin's own
 * `node_modules` has no React, and the primitives are a browser ESM bundle.
 * Nothing here renders.
 *
 * Emits a JSON result; exits 0 only on full pass.
 */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const rootDir = join(here, '..')

const checks = []
const record = (role, ok, detail) => checks.push({ role, ok: ok === true, ...(ok === true ? {} : { detail }) })

/** Minimal stand-ins: enough for the factory to evaluate, and to echo props. */
const reactStub = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
}
const primitivesStub = {
  SettingsForm: function SettingsForm() {},
  SettingsValueField: function SettingsValueField() {},
}

// ── 1. Load the bundle through a stand-in module loader ──────────────────────
let registration
let requiredSpecs = []
const source = await readFile(join(rootDir, 'lib', 'client.js'), 'utf8')
const sandbox = {
  window: {
    __ModuleLoader__: {
      load: (entry) => {
        registration = entry
      },
    },
  },
}
vm.runInNewContext(source, sandbox, { filename: 'lib/client.js' })

record('client bundle calls window.__ModuleLoader__.load', registration !== undefined)
if (registration === undefined) {
  console.log(JSON.stringify({ allPass: false, checks, failures: ['client bundle never registered'] }, null, 2))
  process.exit(1)
}

const pkg = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'))
record('envelope id is the package name', registration.id === pkg.name, `got ${String(registration.id)}`)

const requireShim = (specifier) => {
  requiredSpecs.push(specifier)
  if (specifier === 'react') return reactStub
  if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error(`client half required an unserved module: ${specifier}`)
}

let client
try {
  client = registration.factory(requireShim)
} catch (error) {
  record('factory evaluates', false, String(error && error.message ? error.message : error))
}
record('factory evaluates', client !== undefined)
if (client === undefined) {
  console.log(JSON.stringify({ allPass: false, checks, failures: ['factory threw'] }, null, 2))
  process.exit(1)
}

const allowed = new Set(['react', '@deepseek-ai/dsh-client-ui-primitives'])
record(
  'requires only modules the client runtime serves',
  requiredSpecs.every((specifier) => allowed.has(specifier)),
  requiredSpecs.filter((specifier) => !allowed.has(specifier)).join(','),
)

// ── 2. The row-config registration contract ─────────────────────────────────
const EXPECTED_KEY = `${pkg.name}#zuhui`
record('ROW_KEY is <bundle>#<rowId>', client.ROW_KEY === EXPECTED_KEY, `got ${String(client.ROW_KEY)}`)
record('dictionary namespace is the entry id', client.NS === 'zuhui', `got ${String(client.NS)}`)
record(
  'services injected are slots + locale',
  Array.isArray(client.inject) && client.inject.length === 2 && client.inject.includes('slots') && client.inject.includes('locale'),
  JSON.stringify(client.inject),
)

// `dsh.client.inject` names the client *plugin* packages whose halves must load
// first. Only real plugins belong there — listing a plain library (one without a
// `dsh.client` declaration) is wrong — and the page that declares
// `plugins.row.config` must be among them, or the slot this half targets may not
// exist yet.
const clientInject = pkg?.dsh?.client?.inject
record(
  'dsh.client.inject is a list of scoped package names',
  Array.isArray(clientInject) &&
    clientInject.length > 0 &&
    clientInject.every((name) => typeof name === 'string' && name.startsWith('@')),
  JSON.stringify(clientInject),
)
record(
  'depends on the package declaring plugins.row.config',
  Array.isArray(clientInject) && clientInject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'),
  JSON.stringify(clientInject),
)

const dictionaries = []
const slotRegistrations = []
const fakeCtx = {
  effect: (body) => {
    body()
  },
  locale: { register: (namespace, dictionary) => dictionaries.push({ namespace, dictionary }) },
  slots: {
    inject: (name, contribute) => slotRegistrations.push({ name, entry: contribute() }),
    register: (options, Component) => ({ options, Component }),
  },
}
try {
  client.apply(fakeCtx)
  record('apply() runs', true)
} catch (error) {
  record('apply() runs', false, String(error && error.message ? error.message : error))
}

const dictionary = dictionaries.find((item) => item.namespace === 'zuhui')
record('registers its own dictionary', dictionary !== undefined)
if (dictionary !== undefined) {
  const zhKeys = Object.keys(dictionary.dictionary.zh ?? {}).sort()
  const enKeys = Object.keys(dictionary.dictionary.en ?? {}).sort()
  record(
    'zh and en dictionaries carry the same keys',
    zhKeys.length > 0 && zhKeys.length === enKeys.length && zhKeys.every((key, index) => key === enKeys[index]),
    `zh=${zhKeys.length} en=${enKeys.length}`,
  )
}

record('contributes settings and speech', slotRegistrations.length === 2 && slotRegistrations[1].entry.options.key==='zuhui', `got ${slotRegistrations.length}`)
const slot = slotRegistrations[0]
record('contributes into plugins.row.config', slot !== undefined && slot.name === 'plugins.row.config', slot && slot.name)
if (slot !== undefined && slot.entry !== undefined) {
  record('registers under the zuhui row key', slot.entry.options.key === EXPECTED_KEY, String(slot.entry.options.key))
  record('slot entry carries the locale namespace', slot.entry.options.locale === 'zuhui', String(slot.entry.options.locale))
  record('slot entry has a component', typeof slot.entry.Component === 'function')
  // The summary view is the only branch callable without a renderer; it must be
  // a plain string, because the host renders it inside a description paragraph.
  if (typeof slot.entry.Component === 'function') {
    const summary = slot.entry.Component({ view: 'summary', t: (key) => `T:${key}` })
    record('summary view renders its own copy', typeof summary === 'string' && summary.startsWith('T:'), String(summary))
  }

  // The page is handed a loader for the live provider/model directory rather
  // than a snapshot, so a catalog that answers late still reaches the controls.
  const face = typeof slot.entry.options.inject === 'function' ? slot.entry.options.inject() : undefined
  record(
    'slot entry supplies the model-directory loader',
    face !== undefined && typeof face.loadModelCatalog === 'function',
    JSON.stringify(face === undefined ? null : Object.keys(face)),
  )
  if (face !== undefined && typeof face.loadModelCatalog === 'function') {
    const catalogAnswer = () => ({ ok: true, value: { groups: [{ id: 'demo-provider', name: 'Demo provider', models: [] }], failures: [] } })
    const loadRegistered = []
    const applyWith = (get) => {
      client.apply({
        effect: () => {},
        locale: { register: () => {} },
        slots: {
          inject: (name, contribute) => loadRegistered.push(contribute()),
          register: (options, Component) => ({ options, Component }),
        },
        get,
      })
      return loadRegistered.findLast(x=>x.options.name==='plugins.row.config')?.options?.inject?.()
    }
    // Current DSH publishes the directory on remote.models.catalog().
    const modelsFace = applyWith((name) => (name === 'remote.models' ? { catalog: async () => catalogAnswer() } : undefined))
    let resolved
    try {
      resolved = await modelsFace.loadModelCatalog()
      record('the loader reads the models catalog', resolved?.ok === true, JSON.stringify(resolved))
    } catch (error) {
      record('the loader reads the models catalog', false, String(error && error.message))
    }
    // The pre-split namespace keeps working, so an older host still gets select rows.
    const legacyFace = applyWith((name) =>
      name === 'remote.session' ? { modelCatalog: async () => catalogAnswer() } : undefined,
    )
    let legacyResolved
    try {
      legacyResolved = await legacyFace.loadModelCatalog()
      record('the loader still reads the legacy session catalog', legacyResolved?.ok === true, JSON.stringify(legacyResolved))
    } catch (error) {
      record('the loader still reads the legacy session catalog', false, String(error && error.message))
    }
    // No published catalog must reject (the page then degrades to free text)
    // rather than take the whole page down.
    client.apply({
      effect: () => {},
      locale: { register: () => {} },
      slots: {
        inject: (name, contribute) => loadRegistered.push(contribute()),
        register: (options, Component) => ({ options, Component }),
      },
      get: () => undefined,
    })
    const bareFace = loadRegistered.findLast(x=>x.options.name==='plugins.row.config')?.options?.inject?.()
    let rejected = false
    try {
      await bareFace.loadModelCatalog()
    } catch (_error) {
      rejected = true
    }
    record('the loader refuses when no catalog is published', rejected)
  }
}

// ── 3. Pure conversion rules ────────────────────────────────────────────────
const internals = client.__internals
record('exposes conversion internals for verification', internals !== undefined)
if (internals !== undefined) {
  const { parseDraft, formatValue, readPath, hasPath, buildOps, projectField, SPECS } = internals

  const cases = [
    ['number blank clears', JSON.stringify(parseDraft('number', '  ')) === '{"kind":"clear"}'],
    ['number text blocks the save', parseDraft('number', 'abc') === undefined],
    ['number parses', parseDraft('number', '4000').value === 4000],
    ['boolean true', parseDraft('boolean', 'true').value === true],
    ['boolean false', parseDraft('boolean', 'false').value === false],
    ['text trims', parseDraft('text', '  example-provider ')?.value === 'example-provider'],
    ['text blank clears', parseDraft('text', '').kind === 'clear'],
    ['format number', formatValue('number', 900000) === '900000'],
    ['format unset boolean defaults true', formatValue('boolean', undefined) === 'true'],
    ['format non-string text', formatValue('text', 12) === ''],
  ]
  for (const [role, ok] of cases) record(role, ok)

  const state = {
    value: { roles: { chair: { provider: 'example-provider', maxTokens: 4000 } }, meeting: {} },
    base: { roles: { chair: { provider: '', maxTokens: 4000 } } },
    user: { roles: { chair: { provider: 'example-provider' } } },
  }
  record('readPath reads nested', readPath(state.value, ['roles', 'chair', 'provider']) === 'example-provider')
  record('readPath survives a missing link', readPath(state.value, ['roles', 'nope', 'provider']) === undefined)
  record('hasPath sees the user layer', hasPath(state.user, ['roles', 'chair', 'provider']) === true)
  record('hasPath rejects an inherited default', hasPath(state.user, ['roles', 'chair', 'maxTokens']) === false)

  const specProvider = SPECS.get('roles.chair.provider')
  const specTokens = SPECS.get('roles.chair.maxTokens')
  record(
    'override is presence in the user layer',
    projectField(specProvider, undefined, state).overridden === true &&
      projectField(specTokens, undefined, state).overridden === false,
  )
  record('draft text is echoed', projectField(specProvider, { text: 'demo-provider', clear: false }, state).text === 'demo-provider')
  record(
    'an invalid draft is flagged',
    projectField(specTokens, { text: 'abc', clear: false }, state).invalid === true,
  )
  record(
    'a clear draft is never an override',
    projectField(specProvider, { text: '', clear: true }, state).overridden === false,
  )

  const set = buildOps({ 'roles.mentorA.model': { text: 'example-model', clear: false } }, {})
  record(
    'set carries a path array, not a dotted key',
    set.invalid === false &&
      set.ops.length === 1 &&
      JSON.stringify(set.ops[0]) === JSON.stringify({ op: 'set', path: ['roles', 'mentorA', 'model'], value: 'example-model' }),
    JSON.stringify(set.ops),
  )
  const typed = buildOps({ 'meeting.maxRounds': { text: '3', clear: false } }, {})
  record('numbers are written as numbers', typed.ops[0]?.value === 3, JSON.stringify(typed.ops))
  const cleared = buildOps({ 'roles.chair.provider': { text: '', clear: true } }, { roles: { chair: { provider: 'x' } } })
  record(
    'clearing an overridden field unsets it',
    JSON.stringify(cleared.ops) === JSON.stringify([{ op: 'unset', path: ['roles', 'chair', 'provider'] }]),
    JSON.stringify(cleared.ops),
  )
  const clearUnset = buildOps({ 'roles.chair.provider': { text: '', clear: true } }, {})
  record('clearing an inherited field writes nothing', clearUnset.ops.length === 0, JSON.stringify(clearUnset.ops))
  const blocked = buildOps({ 'meeting.maxRounds': { text: 'abc', clear: false } }, {})
  record('an unparseable draft reports invalid', blocked.invalid === true && blocked.ops.length === 0)
  // `SPECS` is built inside the vm context, so it is a Map from another realm:
  // Check the 25 role fields and nine meeting fields by shape.
  record(
    'the path catalogue covers every role and the meeting',
    typeof SPECS?.size === 'number' && SPECS.size === 36 && SPECS.has('meeting.agentMode') && SPECS.has('meeting.historyLimit') && SPECS.has('meeting.defaultMode') && !SPECS.has('roles.mentorA.maxTokens'),
    `size=${String(SPECS?.size)}`,
  )

  // ── Provider/model dropdown options ──────────────────────────────────────
  const { modelProviderEntries, modelEntries, selectOptions, renderControl } = internals
  const catalog = [
    { id: 'example-provider', name: 'Example', models: [{ id: 'example-model', name: 'Flash' }] },
    { id: 'demo-provider', name: 'Demo provider', models: [{ id: 'demo-model-c', name: 'Model C' }, { id: 5 }] },
    { id: '', name: 'junk', models: [] },
    null,
  ]
  const providers = modelProviderEntries(catalog)
  record(
    'provider options drop malformed groups',
    JSON.stringify(providers) ===
      JSON.stringify([
        { value: 'example-provider', label: 'Example' },
        { value: 'demo-provider', label: 'Demo provider' },
      ]),
    JSON.stringify(providers),
  )
  record(
    'provider options fall back to the id when unnamed',
    modelProviderEntries([{ id: 'x' }])[0]?.label === 'x',
    JSON.stringify(modelProviderEntries([{ id: 'x' }])),
  )
  record(
    'model options follow the selected provider',
    JSON.stringify(modelEntries(catalog, 'demo-provider')) ===
      JSON.stringify([{ value: 'demo-model-c', label: 'Model C' }]),
    JSON.stringify(modelEntries(catalog, 'demo-provider')),
  )
  record('an unknown provider yields no model options', modelEntries(catalog, 'nope').length === 0)

  // The meeting deadline is the WHOLE-meeting budget, not a per-turn limit. Its
  // label used to read "单轮截止", which is precisely the wrong mental model, so
  // the field must keep a hint stating what it really bounds.
  const deadlineSpec = SPECS.get('meeting.deadlineMs')
  record(
    'the meeting deadline field carries an explanatory hint',
    deadlineSpec !== undefined && typeof deadlineSpec.hint === 'string' && deadlineSpec.hint.length > 0,
    JSON.stringify(deadlineSpec),
  )

  const baseOptions = selectOptions([{ value: 'a', label: 'A' }], '', 'INHERIT', 'MISSING')
  record(
    'the inherit row leads the options, entries follow',
    baseOptions.length === 2 &&
      baseOptions[0].value === '' &&
      baseOptions[0].label === 'INHERIT' &&
      baseOptions[1].value === 'a',
    JSON.stringify(baseOptions),
  )
  const keptOptions = selectOptions([{ value: 'a', label: 'A' }], 'stale', 'INHERIT', 'MISSING')
  record(
    'a stored value missing from the directory stays selectable',
    keptOptions.length === 3 &&
      keptOptions[2].value === 'stale' &&
      keptOptions[2].label.includes('MISSING'),
    JSON.stringify(keptOptions),
  )
  const deduped = selectOptions(
    [{ value: 'a', label: 'A' }, { value: 'a', label: 'again' }],
    'a',
    'INHERIT',
    'M',
  )
  record('options are deduplicated', deduped.length === 2, JSON.stringify(deduped))

  // The select branch is pure, so the createElement stub can exercise it: a
  // select-kind field with options must render a <select> holding the option
  // values, and without options it must fall back to a text control.
  const providerSpec = SPECS.get('roles.chair.provider')
  const fieldState = { text: 'demo-provider', overridden: false, invalid: false }
  const collect = (node, out = []) => {
    if (node === null || typeof node !== 'object') return out
    if (typeof node.type === 'string') out.push(node)
    for (const child of node.children ?? []) collect(child, out)
    return out
  }
  const nodes = collect(
    renderControl({
      specification: providerSpec,
      fieldState,
      writable: true,
      t: (key) => `T:${key}`,
      edit: () => {},
      reset: () => {},
      options: selectOptions(providers, 'demo-provider', 'INHERIT', 'MISSING'),
    }),
  )
  const select = nodes.find((node) => node.type === 'select')
  record(
    'provider renders a <select> when the directory is available',
    select !== undefined && select.props.value === 'demo-provider',
    JSON.stringify(nodes.map((node) => node.type)),
  )
  record(
    'the select carries every option value',
    select !== undefined &&
      select.children.map((option) => option.props.value).join(',') === ',example-provider,demo-provider',
    JSON.stringify(select?.children?.map((option) => option.props.value)),
  )
  const withoutOptions = collect(
    renderControl({
      specification: providerSpec,
      fieldState,
      writable: true,
      t: (key) => `T:${key}`,
      edit: () => {},
      reset: () => {},
      options: undefined,
    }),
  )
  record(
    'without a directory the field falls back to free text',
    withoutOptions.every((node) => node.type !== 'select'),
    JSON.stringify(withoutOptions.map((node) => node.type)),
  )
}

// ── 4. Parity with the host schema ──────────────────────────────────────────
// Every writable path must be a volatile leaf of the host Config, or the host
// refuses the write; and every volatile leaf should be reachable from the form.
const host = await import(new URL('../lib/index.js', import.meta.url).href)
const volatilePaths = []
const walk = (schema, path) => {
  const dict = schema?.dict
  if (dict !== undefined && dict !== null && typeof dict === 'object') {
    for (const key of Object.keys(dict)) walk(dict[key], [...path, key])
    return
  }
  if (schema?.meta?.volatile === true) volatilePaths.push(path.join('.'))
}
walk(host.Config, [])
volatilePaths.sort()
const writable = [...client.__internals.SPECS.keys()].sort()
record(
  'form paths == host volatile leaves',
  JSON.stringify(writable) === JSON.stringify(volatilePaths),
  `form=[${writable.join(',')}] host=[${volatilePaths.join(',')}]`,
)

// ── 5. The presets must be VISIBLE in the form ──────────────────────────────
// dsh-settings resolves a form field from the schema default, so a blank default
// renders a blank control and the built-in name / role kind / persona look as
// though they had been deleted. Assert the preset leaves carry the runtime's
// built-in values, and that only the genuinely optional leaves default empty.
const tool = await import(new URL('../lib/tool.js', import.meta.url).href)
// Walk the live schema, not `toJSON()`: that serialization is ref-based
// (`{uid, refs}`) and reconstructing it here would test the wrong thing.
const defaults = {}
const walkDefaults = (schema, path) => {
  const dict = schema?.dict
  if (dict !== undefined && dict !== null && typeof dict === 'object') {
    for (const key of Object.keys(dict)) walkDefaults(dict[key], [...path, key])
    return
  }
  if (schema?.meta?.volatile === true) defaults[path.join('.')] = schema?.meta?.default
}
walkDefaults(host.Config, [])

// Guard against the emptiness check below passing vacuously: if the scan ever
// stops matching the schema shape it must fail loudly rather than report zero
// bad defaults out of zero defaults.
record(
  'the preset default scan covers every volatile leaf',
  Object.keys(defaults).length > 0 && Object.keys(defaults).length === volatilePaths.length,
  `scanned=${Object.keys(defaults).length} volatile=${volatilePaths.length}`,
)

const templates = tool.ROLE_TEMPLATES
const presetMismatches = []
for (const template of templates) {
  const role = `roles.${template.id}`
  // `persona` is no longer compared here. In the built-in templates it is a
  // {neutral, authentic, fantasy} record, while the settings-form default is a
  // plain `''` (the style mechanism fills it at load time, see EMPTY_BY_DESIGN
  // below). Comparing them would always mismatch, so this assertion only checks
  // the identity fields `name` and `roleKind` that the form actually shows.
  if (defaults[`${role}.name`] !== template.name) presetMismatches.push(`${role}.name`)
  if (defaults[`${role}.roleKind`] !== template.roleKind) presetMismatches.push(`${role}.roleKind`)
}
record(
  'role preset defaults are the built-in templates (name + roleKind only; persona is style-filled)',
  presetMismatches.length === 0,
  presetMismatches.join(', '),
)

// Only leaves that mean "inherit" may default empty — a blank anywhere else is
// the bug this section exists to catch. `persona` is
// blank by design: the persona is derived from `meeting.personaStyle`
// plus any plugin-stored override, so a static role default would fight the
// style selector (and must not show a pre-baked persona in the form).
// `agentPreset` IS here since the plugin stopped shipping presets: an empty
// value means "inherit the session preset".
const EMPTY_BY_DESIGN = /\.(provider|model|reasoningEffort|persona|agentPreset)$/
const unexpectedlyEmpty = Object.keys(defaults).filter(
  (path) => !EMPTY_BY_DESIGN.test(path) && (defaults[path] === '' || defaults[path] === undefined),
)
record(
  'every non-optional leaf has a non-empty default',
  unexpectedlyEmpty.length === 0,
  unexpectedlyEmpty.join(', '),
)

// A legacy per-turn limit must no longer change any stage.
let cascadeOk = false
let cascadeDetail
try {
  const onlyMeeting = host.Config({ meeting: { maxTokensPerTurn: 40000 } })
  const loaded = await tool.loadConfig({ fiber: { config: onlyMeeting } })
  cascadeOk = loaded.roles.length > 0 && loaded.roles.every((role) => role.maxTokens === (role.id==='chair'?12000:0))
  cascadeDetail = JSON.stringify(loaded.roles.map((role) => [role.id, role.maxTokens]))
} catch (error) {
  cascadeDetail = String(error && error.message)
}
record('legacy global limit is ignored', cascadeOk, cascadeDetail)

// ── 6. the style mechanism must be visible and byte-consistent ──────────
// The client half mirrors the host's three-style persona system. These checks
// pin the contract the settings form depends on: the style selector offers
// exactly the three built-in styles, the client's 9 preset persona texts are
// byte-identical to the host's `personaFor`, and a blank role persona is
// rendered as a placeholder drawn from the current style (confirming to the
// user that the style supplies the persona) plus a hint that says so.
const personaHelpers = client.__internals
const STYLES = ['neutral', 'authentic', 'fantasy']
const ROLES3 = ['chair', 'mentorA', 'mentorB']

// 10. The personaStyle enum field must offer exactly the three built-in styles.
{
  const styleSpec = personaHelpers?.SPECS?.get('meeting.personaStyle')
  const opts = Array.isArray(styleSpec?.options) ? styleSpec.options.map((option) => option.value) : []
  record(
    'meeting.personaStyle offers exactly the three built-in styles',
    JSON.stringify(opts) === JSON.stringify(STYLES),
    `opts=${JSON.stringify(opts)}`,
  )
}

// 11. zh and en dictionaries carry the same keys — already asserted above, in
//     the dictionary section ("zh and en dictionaries carry the same keys").
//     No duplicate check is added here; that earlier assertion covers it.

// 12. The client's 9 preset personas are byte-equal to the host's `personaFor`.
{
  const mismatches = []
  for (const role of ROLES3) {
    for (const style of STYLES) {
      const hostText = tool.personaFor(role, style)
      const clientText = personaHelpers?.personaFor?.(role, style)
      if (clientText !== hostText) mismatches.push(`${role}/${style}`)
    }
  }
  record(
    'client 9 preset personas are byte-equal to the host personaFor',
    mismatches.length === 0,
    `mismatch=${mismatches.join(',') || 'none'} clientBlockRoles=${JSON.stringify(Object.keys(personaHelpers?.CLIENT_PERSONAS ?? {}))}`,
  )
}

// 13. A blank role persona is filled from the current style as a visible
//     placeholder, and the field carries a hint saying the style provides it.
//     The page resolves the placeholder as personaFor(role, meetingStyle(...));
//     both helpers are exposed, so we exercise the real resolution and then the
//     render path (renderControl forwards the placeholder to the text control).
{
  // (a) The style resolver picks a user-selected fantasy draft.
  const drafts = { 'meeting.personaStyle': { text: 'fantasy', clear: false } }
  const state = { value: { meeting: {}, roles: {} }, base: {}, user: {} }
  const resolvedStyle = personaHelpers?.meetingStyle?.(drafts, state)
  const blankPlaceholder = personaHelpers?.personaFor?.('mentorA', resolvedStyle)
  // (b) The render path forwards a placeholder onto a text control's props.
  const personaSpec = personaHelpers?.SPECS?.get('roles.mentorA.persona')
  const control = personaHelpers?.renderControl?.({
    specification: personaSpec,
    fieldState: { text: '', overridden: false, invalid: false },
    writable: true,
    t: (key) => `T:${key}`,
    edit: () => {},
    reset: () => {},
    placeholder: blankPlaceholder,
  })
  const forwarded = control?.props?.placeholder
  record(
    'a blank role persona resolves to the current style, not an empty string',
    resolvedStyle === 'fantasy' && blankPlaceholder === tool.personaFor('mentorA', 'fantasy'),
    `style=${String(resolvedStyle)}`,
  )
  record(
    'the persona placeholder is forwarded onto the rendered control',
    forwarded === blankPlaceholder,
    JSON.stringify(String(forwarded)),
  )
  record(
    'the persona field carries a hint explaining the style fills it',
    typeof personaSpec?.hint === 'string' && personaSpec.hint.length > 0,
    JSON.stringify(personaSpec?.hint),
  )
}

const stream = client.__internals.speechStream()
const sample = JSON.stringify({answer:'中文"引文"\n公式 Δx 与 `code`',items:[{why:'说明'}]})
let mid
for(let i=0;i<=sample.length;i++){
  const view=stream(sample.slice(0,i))
  if(i===16) mid=view.partial
}
record('stream shows partial Chinese and decodes escaped tokens',mid?.includes('中文')&&stream(sample).rows[0]?.[1]===JSON.parse(sample).answer)
record('retry clears previous stream',stream('{"answer":"新').rows.length===0)
// Confirm only a reviewed delta, even when a second settings editor races us.
{
  const { buildOps, consentPlan, commitPlan } = internals
  const a = { provider: 'one', model: 'same' }
  const b = { provider: 'two', model: 'same' }
  const other = { provider: 'unused', model: 'saved' }
  const value = { meeting: { agentMode: 'native' }, roles: { chair: a, mentorA: a, mentorB: other },
    extraRoles: [{ ...b, name: 'extra' }, { ...other, enabled: false }] }
  const state = { value, revision: 7, base: { roles: { mentorB: { model: '' } } } }
  const ops = buildOps({
    'meeting.agentMode': { text: 'auto' }, 'roles.mentorA.provider': { text: 'two' },
    'roles.mentorB.enabled': { text: 'false' },
  }).ops
  let snap = { revision: 8, status: 'ready', writable: true,
    value: { enabled: false, allowedModels: [other, a], defaultModel: other } }
  const writes = []
  const scope = { getSnapshot: () => snap, mutate: async (...args) => { writes.push(args); return true } }
  const form = { state, mutate: async (...args) => { writes.push(args); return true } }
  const prepare = (changes = ops) => consentPlan(state, changes, () => scope)
  const plan = prepare()
  const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y)
  record('reactivation discloses dormant routes and deduplicates by exact pair',
    eq(plan.restore, [other, a]) && eq(plan.add, [b]) && !writes.length)
  record('native path never opens global settings', !consentPlan(state, [], () => { throw Error('native') }).grant)
  record('cancel writes nothing', await commitPlan(form, plan, 'cancel') === 'cancel' && !writes.length)
  record('denied role save cannot expand global authority',
    await commitPlan({ state, mutate: async () => false }, plan, 'grant') === 'failed' && !writes.length)
  record('approved change preserves default and unrelated routes with both revision fences',
    await commitPlan(form, plan, 'grant') === 'granted' && eq(writes, [[ops, 7], [[
      { op: 'set', path: ['allowedModels'], value: [other, a, b] },
      { op: 'set', path: ['enabled'], value: true },
    ], 8]]))
  writes.length = 0
  snap = { ...snap, revision: 9 }
  record('stale authorization must be reviewed again',
    await commitPlan(form, plan, 'grant') === 'conflict' && !writes.length)
  snap.value = { enabled: true, allowedModels: [a, b] }
  record('disabled roles and already authorized routes need no grants', !prepare().grant)
  const inherited = prepare([...ops.slice(0, 2), { op: 'unset', path: ['roles','mentorB','model'] }])
  record('reset inherits base without guessing a model', inherited.inherited && !inherited.grant)
  snap.value = { enabled: true, allowedModels: [a] }
  record('saving roles alone never updates the list',
    await commitPlan(form, prepare(), 'only') === 'skipped' && writes.length === 1 && writes[0][1] === 7)
  scope.mutate = async () => false
  record('partial failure is reported after accepted role save', await commitPlan(form, prepare(), 'grant') === 'partial')
  snap.writable = false
  record('read-only settings cannot trigger a grant', !prepare().grant && prepare().notice === 'authUnavailable')
  record('missing settings service preserves legacy role editing', consentPlan(state, ops, () => undefined).notice === 'authUnavailable')
  snap = { revision: 11, writable: true, status: 'ready', value: { enabled: false, allowedModels: [a, b] } }
  const enableOnly = prepare()
  record('dormant but complete list requires consent without replacing routes',
    eq(enableOnly.restore, [a, b]) && eq(enableOnly.grant.changes, [{ op: 'set', path: ['enabled'], value: true }]))
  writes.length = 0
  record('stale role draft cannot enable shared settings',
    await commitPlan({ ...form, state: { ...state, revision: 10 } }, enableOnly, 'grant') === 'conflict' && !writes.length)
  const unchanged = consentPlan({ ...state, value: { ...value, meeting: { agentMode: 'auto' } } }, [], () => scope)
  scope.mutate = async () => { throw Error('lost response') }
  record('recheck without edits reports uncertain access and never resubmits roles',
    await commitPlan(form, unchanged, 'grant') === 'retryAccess' && !writes.length)
  snap.value = { enabled: true, allowedModels: [a, null] }
  record('malformed host list is never overwritten', !prepare().grant && prepare().notice === 'authUnavailable')
  const blank = { ...state, value: { meeting: { agentMode: 'auto' }, roles: {} } }
  const parentOnly = consentPlan(blank, [], () => { throw Error('no configured models') })
  record('parent-only meeting never opts into global selection', parentOnly.inherited && !parentOnly.grant && !parentOnly.notice)
}
const failures = checks.filter((check) => check.ok !== true)
const allPass = failures.length === 0
console.log(JSON.stringify({ allPass, checks, failures }, null, 2))
process.exit(allPass ? 0 : 1)
