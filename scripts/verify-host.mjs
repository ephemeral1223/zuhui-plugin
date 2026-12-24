#!/usr/bin/env node
/**
 * verify-host.mjs — offline validation of the emitted host build.
 *
 * Validates the compiled host module and its contract with the browser form.
 *
 *   1. `node --check` each emitted file (the host ESM files and the browser
 *      half, which is a classic-script registration and parses as JS).
 *   2. Asserts the browser half ships AND is wired: `exports["./client"]` names
 *      an existing file, `dsh.client.platform` is `web` (the client module
 *      system mounts a half only for a web declaration), and that file is a
 *      `window.__ModuleLoader__.load` registration for this package.
 *   3. Confirms no local `zuhui-roles.json` ships in `lib/`.
 *   4. Confirms the `dsh.bundle.patch` file declared in package.json exists and
 *      is non-empty (otherwise the published package would omit the host row).
 *
 * Emits a JSON result; process exits 0 only on full pass.
 */
import { readFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = join(here, '..');
const libDir = join(rootDir, 'lib');
const BUNDLE_FILES = ['index.js', 'tool.js', 'skill.js', 'client.js'];

const checks = [];

// 1. Syntax-check each emitted file.
for (const f of BUNDLE_FILES) {
  const p = join(libDir, f);
  // No piped stdio: the DSH workspace-write sandbox cannot create the named
  // pipes a captured child would need (EPERM), so judge by exit status alone.
  const result = spawnSync(process.execPath, ['--check', p], { stdio: 'ignore' });
  if (result.status === 0) checks.push({ file: f, nodeCheck: 'pass' });
  else {
    checks.push({
      file: f,
      nodeCheck: 'fail',
      error: result.error ? String(result.error) : `node --check exited ${String(result.status)}`,
    });
  }
}

// 2. The browser half must ship AND be wired for the client module system: the
//    loader mounts a half only when `dsh.client.platform` is `web`, and reads it
//    from `exports["./client"]`.
let clientOk = false;
let clientError;
try {
  const pkg = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'));
  const clientRel = pkg?.exports?.['./client'];
  const platform = pkg?.dsh?.client?.platform;
  if (typeof clientRel !== 'string') {
    clientError = 'package.json exports no string "./client"';
  } else if (platform !== 'web') {
    clientError = `dsh.client.platform is ${JSON.stringify(platform)}, expected "web"`;
  } else {
    await access(join(rootDir, clientRel));
    const src = await readFile(join(rootDir, clientRel), 'utf8');
    clientOk = /__ModuleLoader__\s*\.\s*load\s*\(/.test(src) && src.includes(`id: ${JSON.stringify(pkg.name)}`);
    clientError = clientOk ? undefined : 'client bundle is not a module-loader registration for this package';
  }
} catch (e) {
  clientError = String(e.message || e);
}
checks.push({
  role: 'browser half ships + exports["./client"] + dsh.client.platform=web',
  ok: clientOk,
  error: clientError,
});

// 3. Assert no roles file ships in lib/.
let rolesFileShipped = false;
try {
  await access(join(libDir, 'zuhui-roles.json'));
  rolesFileShipped = true;
} catch {
  /* absent — expected */
}
checks.push({ role: 'lib/zuhui-roles.json must be absent', ok: !rolesFileShipped });

// 4. Bundle patch file exists and declares ONLY the plugin row. Installing the
//    plugin must not add agent presets to the host registry, and the built tool
//    must not carry the ids of presets the plugin no longer ships.
let patchOk = false;
let patchError;
try {
  const pkg = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'));
  const patchPath = pkg?.dsh?.bundle?.patch;
  if (!patchPath) {
    patchError = 'package.json missing dsh.bundle.patch';
  } else {
    const src = await readFile(join(rootDir, patchPath), 'utf8');
    const problems = [];
    if (src.trim().length === 0 || !/^\s*- insert:/m.test(src)) problems.push('missing "insert:" key');
    if (!/^\s*- id: zuhui$/m.test(src)) problems.push('missing plugin row "- id: zuhui"');

    if (/dsh-agent-preset/.test(src)) problems.push('patch must not declare agent presets');
    if (/dsh-persona/.test(src)) problems.push('patch must not declare preset rows (dsh-persona found)');
    if (/preset-zuhui-/.test(src)) problems.push('patch must not declare preset-zuhui-* rows');
    // The tool still hands a user-chosen preset id to the child, but must not
    // carry ids of presets the plugin no longer ships.
    const built = await readFile(join(rootDir, 'lib', 'tool.js'), 'utf8');
    if (!/spec\.agentPreset\s*=/.test(built)) problems.push('lib/tool.js never sets spec.agentPreset');
    for (const id of ['zuhui-chair', 'zuhui-producer', 'zuhui-reviewer']) {
      if (built.includes("'" + id + "'")) problems.push('lib/tool.js still names removed preset ' + id);
    }
    patchOk = problems.length === 0;
    patchError = patchOk ? undefined : problems.join('; ');
  }
} catch (e) {
  patchError = String(e.message || e);
}
checks.push({ role: 'dsh.bundle.patch: plugin row only (no bundled agent presets)', ok: patchOk, error: patchError });

// 5. Runtime load: the emitted entry must actually import, and its `Config`
//    schema must resolve. This is the check that catches a load-blocking
//    dependency mismatch — a plugin linked into a profile resolves through its
//    real path, so a stale plugin-local schemastery (which lacks `volatile()`)
//    throws at import and takes the whole plugin down. `{}` placeholders are
//    what the settings form leaves for untouched volatile fields.
let loadOk = false;
let loadError;
let volatileOk = false;
let resolveOk = false;
/** @type {any[]} */
let registeredSpecs = [];
try {
  const mod = await import(new URL('../lib/index.js', import.meta.url).href);
  loadOk = true;
  const cfg = mod.Config;
  // The host detects a usable schema by duck-typing `toJSON`.
  loadOk = cfg !== undefined && 'toJSON' in cfg;
  if (!loadOk) loadError = 'Config export missing or not a schema (no toJSON)';
  volatileOk = cfg?.dict?.roles?.dict?.chair?.dict?.provider?.meta?.volatile === true
    && cfg?.dict?.meeting?.dict?.maxRounds?.meta?.volatile === true;
  // Must not throw: volatile is illegal under an array element and would make
  // the whole schema unresolvable, breaking the settings form and config reads.
  cfg({});
  resolveOk = true;
  // Mount the plugin the way the host loader does.
  const registeredNames = [];
  registeredSpecs = [];
  mod.apply(
    {
      fiber: { config: { roles: { chair: { provider: {}, maxTokens: {} } }, meeting: { maxRounds: {} } } },
      tools: { register: (spec) => { registeredNames.push(spec?.name); registeredSpecs.push(spec); } },
      inject: () => {}, logger: () => {}, on: () => {}, effect: () => {},
    },
    undefined,
  );
  if (!registeredNames.includes('zuhui')) {
    loadOk = false;
    loadError = `apply() did not register the zuhui tool (got ${JSON.stringify(registeredNames)})`;
  }
  if (!registeredNames.includes('zuhui_resume')) {
    loadOk = false;
    loadError = `apply() did not register the zuhui_resume tool (got ${JSON.stringify(registeredNames)})`;
  }
} catch (e) {
  loadOk = false;
  loadError = e.constructor.name + ': ' + e.message;
}
checks.push({ role: 'lib/index.js imports + Config exports a usable schema', ok: loadOk, error: loadError });
checks.push({ role: 'editable leaves carry volatile (settings auto-form)', ok: volatileOk });
checks.push({ role: 'Config resolves with {} volatile placeholders + registers zuhui', ok: resolveOk });

// 5b. Every registered `output.schema` must stay inside the JSON-schema subset the
// host's ToolsService.register accepts. The host rejects the WHOLE plugin when one
// tool's output schema is out of subset (0.2.2 added "type arrays are not supported"),
// and the failure surfaces as "plugin installed but no tool appears", with the real
// error only in the host log. Catch it here instead of in a bug report.
const SCHEMA_KEYWORDS = new Set([
  'type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items',
  'enum', 'const', 'description', 'title', 'default', 'examples',
]);
const SCHEMA_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'null', 'object', 'array', 'json']);
function schemaProblems(node, path, out) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) { out.push(`${path} must be a schema object`); return out; }
  for (const key of Object.keys(node)) if (!SCHEMA_KEYWORDS.has(key)) out.push(`${path}.${key} is not a supported keyword`);
  if (node.type !== undefined) {
    if (typeof node.type !== 'string') out.push(`${path}.type must be a single type string (type arrays are not supported)`);
    else if (!SCHEMA_TYPES.has(node.type)) out.push(`${path}.type ${JSON.stringify(node.type)} is not a known type`);
  }
  if (node.oneOf !== undefined) {
    if (!Array.isArray(node.oneOf) || node.oneOf.length < 2) out.push(`${path}.oneOf must be an array of at least two schemas`);
    else node.oneOf.forEach((branch, i) => schemaProblems(branch, `${path}.oneOf[${i}]`, out));
    for (const key of ['properties', 'required', 'additionalProperties', 'items', 'enum', 'const']) {
      if (node[key] !== undefined) out.push(`${path} carries both oneOf and ${key}`);
    }
  }
  if (node.properties !== undefined) {
    if (node.type !== 'object') out.push(`${path}.properties requires type "object"`);
    if (node.properties === null || typeof node.properties !== 'object' || Array.isArray(node.properties)) out.push(`${path}.properties must be an object`);
    else for (const [key, child] of Object.entries(node.properties)) schemaProblems(child, `${path}.properties.${key}`, out);
  }
  if (node.required !== undefined) {
    if (!Array.isArray(node.required)) out.push(`${path}.required must be an array`);
    else for (const name of node.required) {
      if (typeof name !== 'string') out.push(`${path}.required must name strings`);
      else if (!node.properties || !(name in node.properties)) out.push(`${path}.required names ${JSON.stringify(name)} which is not in properties`);
    }
  }
  if (node.additionalProperties !== undefined && typeof node.additionalProperties !== 'boolean') out.push(`${path}.additionalProperties must be a boolean`);
  if (node.items !== undefined) {
    if (node.type !== 'array') out.push(`${path}.items requires type "array"`);
    schemaProblems(node.items, `${path}.items`, out);
  }
  if (node.enum !== undefined && (!Array.isArray(node.enum) || node.enum.length === 0)) out.push(`${path}.enum must be a non-empty array`);
  return out;
}
{
  const problems = [];
  for (const spec of registeredSpecs) {
    const where = `tool ${JSON.stringify(spec?.name)}`;
    if (spec?.output === undefined || typeof spec.output?.render !== 'function') { problems.push(`${where}: output.render is not a function`); continue; }
    if (spec.output.schema === undefined) continue;
    for (const p of schemaProblems(spec.output.schema, `${where} output.schema`, [])) problems.push(p);
    if (spec.timeoutMs !== undefined && (!Number.isFinite(spec.timeoutMs) || spec.timeoutMs <= 0)) problems.push(`${where}: timeoutMs must be a positive finite number`);
  }
  checks.push({
    role: 'every output.schema stays inside the host JSON-schema subset',
    ok: problems.length === 0,
    error: problems.length === 0 ? undefined : problems.join('; '),
  });
}

// 6a. Persona content — structure of the style preset set itself.
// `PERSONA_STYLES` is the single source of the choices offered to the user; the
// settings schema and the load-time `unifyPersonaStyle` both key off it.
let personaStructOk = false;
let personaStructDetail;
let personaUniqueOk = false;
let personaUniqueDetail;
let phraseOk = false;
let phraseDetail;
let disciplineOk = false;
let disciplineDetail;
try {
  const tm = await import(new URL('../lib/tool.js', import.meta.url).href);
  personaStructOk =
    Array.isArray(tm.PERSONA_STYLES) &&
    tm.PERSONA_STYLES.length === 3 &&
    tm.PERSONA_STYLES[0] === 'neutral' &&
    tm.PERSONA_STYLES[1] === 'authentic' &&
    tm.PERSONA_STYLES[2] === 'fantasy';
  personaStructDetail = personaStructOk ? undefined : JSON.stringify(tm.PERSONA_STYLES);
  // 2. `personaFor(id, style)` for all 9 combos returns a non-empty, mutually
  //    distinct text — so a style is never "the same persona by accident".
  const roles = ['chair', 'mentorA', 'mentorB'];
  const styles = ['neutral', 'authentic', 'fantasy'];
  const got = {};
  for (const r of roles) for (const s of styles) got[`${r}/${s}`] = tm.personaFor(r, s);
  const values = Object.values(got);
  personaUniqueOk =
    values.every((v) => typeof v === 'string' && v.length > 0) &&
    new Set(values).size === values.length;
  personaUniqueDetail = personaUniqueOk ? undefined : JSON.stringify(got);
  // 3. authentic mentorA & mentorB embed every phrase-book line (asserted one by
  //    one); authentic chair embeds none — the phrase-book is the two reviewers'
  //    voice, not the host's.
  // 4. fantasy's three personas embed none of the phrase-book, and carry an
  //    encourage/affirm keyword, proving they are the supportive register.
  const pb = tm.PHRASE_BOOK;
  const phraseBookPresent = Array.isArray(pb) && pb.length > 0;
  const authA = tm.personaFor('mentorA', 'authentic');
  const authB = tm.personaFor('mentorB', 'authentic');
  const authChair = tm.personaFor('chair', 'authentic');
  const fantasyTexts = ['chair', 'mentorA', 'mentorB'].map((r) => tm.personaFor(r, 'fantasy'));
  const AUTH_AFFIRM = ['温和', '鼓励', '肯定', '支持', '建设性'];
  if (phraseBookPresent) {
    const missingA = pb.filter((p) => !authA.includes(p));
    const missingB = pb.filter((p) => !authB.includes(p));
    const chairHas = pb.filter((p) => authChair.includes(p));
    const fantasyHas = pb.filter((p_0) => fantasyTexts.some((t) => t.includes(p_0)));
    const affirmOk = fantasyTexts.every((t) => AUTH_AFFIRM.some((k) => t.includes(k)));
    phraseOk =
      missingA.length === 0 && missingB.length === 0 &&
      chairHas.length === 0 && fantasyHas.length === 0 && affirmOk;
    phraseDetail = phraseOk
      ? undefined
      : JSON.stringify({ missingA, missingB, chairHas, fantasyHas, affirmOk });
  } else {
    phraseOk = false;
    phraseDetail = 'PHRASE_BOOK is not exported as a non-empty array';
  }
  // 5. Every mentorA (all three styles) keeps the factual-discipline gate, so
  //    the style switch never trades away the "不编造" guarantee.
  disciplineOk = styles.every((s) => tm.personaFor('mentorA', s).includes('不编造'));
  disciplineDetail = disciplineOk ? undefined : 'a mentorA persona lost the 不编造 discipline line';
} catch (e) {
  personaStructDetail = String(e.message || e);
  personaUniqueDetail = String(e.message || e);
  phraseDetail = String(e.message || e);
  disciplineDetail = String(e.message || e);
}
checks.push({ role: 'PERSONA_STYLES is exactly [neutral, authentic, fantasy]', ok: personaStructOk, error: personaStructDetail });
checks.push({ role: 'personaFor gives 9 non-empty mutually-different styles × roles', ok: personaUniqueOk, error: personaUniqueDetail });
checks.push({ role: 'authentic mentorA/B hold every phrase-book line; chair authentic & all fantasy hold none + affirm', ok: phraseOk, error: phraseDetail });
checks.push({ role: 'all mentorA personas keep the 不编造 factual-discipline line', ok: disciplineOk, error: disciplineDetail });

// 6b. Style selection through the PRODUCTION read path. These all go through
//     `loadConfig`, so they cover the same route a real meeting takes: the row
//     config's parsed `meeting.personaStyle` chooses the persona, an explicit
//     persona byte-equal to a preset is treated as "not set", a user's custom
//     text is never overwritten, and an unknown style degrades to neutral.
let styleProdOk = false;
let styleProdDetail;
let stylePresetEqualsOk = false;
let stylePresetEqualsDetail;
let styleCustomKeptOk = false;
let styleCustomKeptDetail;
let styleNonsenseOk = false;
let styleNonsenseDetail;
try {
  const tm = await import(new URL('../lib/tool.js', import.meta.url).href);
  const hm = await import(new URL('../lib/index.js', import.meta.url).href);
  const roles = ['chair', 'mentorA', 'mentorB'];
  const byId = (loaded) => Object.fromEntries(loaded.roles.map((r) => [r.id, r]));
  // NOTE: the shared `Config` schema memoizes its leaf vnodes on the FIRST parse.
  // A later parse that OMITS a role key silently drops any value written to that
  // (now memoized-as-absent) path. Every style parse therefore always supplies
  // all three role keys, each with an explicit `persona` leaf, so no path ever
  // gets memoized as absent. The `''` persona means "unset" → loadConfig applies
  // the style persona, which is the behavior the checks below assert.
  const cfg = (style, personas) => hm.Config({
    meeting: { personaStyle: style },
    roles: { chair: { persona: personas.chair }, mentorA: { persona: personas.mentorA }, mentorB: { persona: personas.mentorB } },
  });
  // 6. personaStyle 'authentic' → all three personas equal personaFor(id, authentic)
  //    when none of them carry a user-supplied value (`''` = unset).
  {
    const parsed = cfg('authentic', { chair: '', mentorA: '', mentorB: '' });
    const loaded = await tm.loadConfig({ fiber: { config: parsed } });
    const map = byId(loaded);
    styleProdOk = roles.every((r) => map[r]?.persona === tm.personaFor(r, 'authentic'));
    styleProdDetail = styleProdOk ? undefined : JSON.stringify(roles.map((r) => [r, map[r]?.persona && map[r].persona.slice(0, 20)]));
  }
  // 7. An explicit persona equal to a preset counts as "not set" → still the
  //    style persona.
  {
    const parsed = cfg('authentic', { chair: '', mentorA: tm.personaFor('mentorA', 'neutral'), mentorB: '' });
    const loaded = await tm.loadConfig({ fiber: { config: parsed } });
    const map = byId(loaded);
    stylePresetEqualsOk = map.mentorA?.persona === tm.personaFor('mentorA', 'authentic');
    stylePresetEqualsDetail = stylePresetEqualsOk ? undefined : JSON.stringify({ got: map.mentorA?.persona && map.mentorA.persona.slice(0, 20), want: 'authentic' });
  }
  // 8. A user's custom text is preserved as-is, not overridden by the style.
  {
    const custom = '这是用户自己写的人设文本xyz';
    const parsed = cfg('authentic', { chair: '', mentorA: '', mentorB: custom });
    const loaded = await tm.loadConfig({ fiber: { config: parsed } });
    const map = byId(loaded);
    styleCustomKeptOk = map.mentorB?.persona === custom;
    styleCustomKeptDetail = styleCustomKeptOk ? undefined : JSON.stringify({ got: map.mentorB?.persona, want: custom });
  }
  // The schema rejects unknown styles. An absent style resolves to neutral.
  {
    let threw = false;
    let throwMsg = '';
    try {
      hm.Config({ meeting: { personaStyle: 'nonsense' } });
    } catch (e) {
      threw = true;
      throwMsg = String(e.message || e);
    }
    // The schema must reject the invalid literal.
    styleNonsenseOk = threw && /personaStyle/.test(throwMsg);
    // And an absent style must really fall back to neutral through loadConfig
    // (established keys so the shared schema applies values).
    if (styleNonsenseOk) {
      const parsed = cfg('neutral', { chair: '', mentorA: '', mentorB: '' });
      const loaded = await tm.loadConfig({ fiber: { config: parsed } });
      const map = byId(loaded);
      styleNonsenseOk = roles.every((r) => map[r]?.persona === tm.personaFor(r, 'neutral'));
    }
    styleNonsenseDetail = styleNonsenseOk ? undefined : `schema did not reject nonsense (threw=${threw} msg=${throwMsg}) or neutral fallback failed`;
  }
} catch (e) {
  styleProdDetail = String(e.message || e);
  stylePresetEqualsDetail = String(e.message || e);
  styleCustomKeptDetail = String(e.message || e);
  styleNonsenseDetail = String(e.message || e);
}
checks.push({ role: 'loadConfig style authentic selects authentic personas for all roles', ok: styleProdOk, error: styleProdDetail });
checks.push({ role: 'explicit persona equal to a preset is treated as unset (still style persona)', ok: stylePresetEqualsOk, error: stylePresetEqualsDetail });
checks.push({ role: "a user's custom persona text is not overridden by the style", ok: styleCustomKeptOk, error: styleCustomKeptDetail });
checks.push({ role: 'an unknown personaStyle degrades to neutral without throwing', ok: styleNonsenseOk, error: styleNonsenseDetail });

// 6. The `status` word set (consensus|disagreement|degraded|error) and the
//    "not converged → report converged" ban. The legacy preset fork that used to
//    mirror this file is gone (0.3.2), so the host build is the only copy left.
const WORD_SET = ['consensus', 'disagreement', 'degraded', 'error'];
let hostsrc = '';
try { hostsrc = await readFile(join(libDir, 'tool.js'), 'utf8'); } catch {}
const hasFabricated = (s) => /\?\s*['"]converged['"]/.test(s) || /status\s*=\s*['"]converged['"]/.test(s);
const wordSetOk = (s) => WORD_SET.every((w) => new RegExp(`['"]${w}['"]`).test(s));
const statusConsistency = hostsrc.length > 0 && !hasFabricated(hostsrc) && wordSetOk(hostsrc);
checks.push({
  role: 'host build declares the status word-set and has no fabricated-converged path',
  ok: statusConsistency,
  flag: hasFabricated(hostsrc) ? 'fabricated-converged found' : undefined,
});

// 7. The built-in personas are the "presets" a user sees in the settings form.
//    With the standalone preset fork removed (0.3.2) the host copy is the only
//    one left, so this pins its own invariants instead of an inter-file diff:
//    all three persona styles × three built-in roles (9 groups) must resolve to
//    non-empty, per-role distinct text; neutral must equal the historical
//    DEFAULT_PERSONAS entry; and the 4-key export must stay populated. A blank
//    persona is how a role silently starts improvising its own instructions.
let personaOk = false;
let personaDetail;
try {
  const host = await import(new URL('../lib/tool.js', import.meta.url).href);
  const roles = ['chair', 'mentorA', 'mentorB'];
  const styles = ['neutral', 'authentic', 'fantasy'];
  const dpKeys = ['chair', 'mentorA', 'mentorB', 'extra'];
  const problems = [];
  for (const role of roles) {
    const perStyle = [];
    for (const style of styles) {
      const text = typeof host.personaFor === 'function' ? host.personaFor(role, style) : undefined;
      if (typeof text !== 'string' || text.trim().length === 0) problems.push(`${role}/${style}: empty`);
      perStyle.push(text);
    }
    if (new Set(perStyle).size !== perStyle.length) problems.push(`${role}: the three styles are not distinct`);
    if (perStyle[0] !== host.DEFAULT_PERSONAS?.[role]) problems.push(`${role}: neutral != DEFAULT_PERSONAS.${role}`);
  }
  for (const key of dpKeys) {
    const text = host.DEFAULT_PERSONAS?.[key];
    if (typeof text !== 'string' || text.trim().length === 0) problems.push(`DEFAULT_PERSONAS.${key}: empty`);
  }
  personaOk = problems.length === 0;
  personaDetail = personaOk ? undefined : problems.join('; ');
} catch (e) {
  personaDetail = String(e.message || e);
}
checks.push({ role: 'built-in personas: 9 style×role groups non-empty and distinct, DEFAULT_PERSONAS populated', ok: personaOk, error: personaDetail });

// 8. The runtime-configuration projection the minutes print. This line is what
//    answers "did my maxTokens actually reach the run" — the plugin reads its
//    row config at mount time, so a change made afterwards silently keeps the
//    old number, and a `max-tokens` failure looks identical either way. It must
//    therefore state the numbers the run used and say "(默认)" rather than
//    printing a misleading 0.
let effectiveOk = false;
let effectiveDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const rows = toolModule.describeEffectiveRoles([
    { id: 'chair', provider: 'demo-provider', model: 'demo-model-c', maxTokens: 40000, reasoningEffort: 'low' },
    { id: 'mentorA', provider: '', model: '', maxTokens: 0 },
    null,
  ]);
  const lines = rows.map(toolModule.formatEffectiveRole);
  effectiveOk =
    rows.length === 2 &&
    rows[0].maxTokens === 40000 &&
    rows[1].maxTokens === 0 &&
    lines[0].includes('demo-provider/demo-model-c') &&
    lines[0].includes('40000') &&
    lines[0].includes('low') &&
    lines[1].includes('(默认)') &&
    lines[1].includes('(模型默认)');
  effectiveDetail = JSON.stringify({ rows, lines });
} catch (e) {
  effectiveDetail = String(e.message || e);
}
checks.push({
  role: 'effective-role projection states the numbers the run used',
  ok: effectiveOk,
  error: effectiveOk ? undefined : effectiveDetail,
});

// 9. The legacy `preset/` base is GONE (0.3.2): it shipped a second, hand-synced
//    copy of this tool that still carried the old failover behaviour, and the
//    host stopped reading that directory form anyway. Pin the removal so neither
//    a stray directory nor a dangling export can creep back into the package.
let presetGoneOk = false;
let presetGoneDetail;
try {
  const problems = [];
  try { await access(join(rootDir, 'preset')); problems.push('preset/ directory still exists'); } catch {}
  const pkg = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'));
  if (Object.prototype.hasOwnProperty.call(pkg.exports ?? {}, './preset')) problems.push('package.json exports still maps "./preset"');
  if ((pkg.files ?? []).includes('preset')) problems.push('package.json files still lists "preset"');
  // Docs may still name the deleted fork (to explain the removal), so match
  // import / path-join statements rather than the bare file name.
  const LOADS_FORK = /(?:from|import|require)\s*\(?\s*['"][^'"]*(?:zuhui-tool\.mjs|preset\/index\.js)['"]/;
  const JOINS_PRESET = /join\s*\([^)]*['"](?:\.\/)?preset['"]/;
  const scanned = ['src/tool.ts', 'src/index.ts', 'lib/tool.js', 'lib/index.js', 'lib/types/tool.d.ts', 'lib/types/index.d.ts'];
  for (const rel of scanned) {
    let text = '';
    try { text = await readFile(join(rootDir, rel), 'utf8'); } catch { problems.push(`${rel}: missing`); continue; }
    if (LOADS_FORK.test(text)) problems.push(`${rel}: still imports the removed preset base`);
    if (JOINS_PRESET.test(text)) problems.push(`${rel}: still path-joins a preset/ directory`);
  }
  presetGoneOk = problems.length === 0;
  presetGoneDetail = problems.join('; ');
} catch (e) {
  presetGoneDetail = String(e.message || e);
}
checks.push({ role: 'legacy preset/ base removed (directory, exports, files, references)', ok: presetGoneOk, error: presetGoneOk ? undefined : presetGoneDetail });

// 10. The volatile-decoding rule, tested through the PRODUCTION read path.
//     `fiber.config` is the schema's PARSED output, so every `.volatile()` leaf
//     arrives as a runtime wrapper even when the row config supplies a value.
//     Reading it raw made the whole row config look empty and silently pinned
//     every role to the built-in 4000 — while the settings page showed 40000.
let volatileDecodeOk = false;
let volatileDecodeDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const hostModule = await import(new URL('../lib/index.js', import.meta.url).href);
  const supplied = {
    roles: {
      chair: { provider: 'example-provider', model: 'demo-model-a', maxTokens: 40000 },
      mentorA: { provider: 'example-provider', model: 'demo-model-b', maxTokens: 40000 },
      mentorB: { provider: 'alternate-provider', model: 'example-model', maxTokens: 40000 },
    },
    meeting: { maxTokensPerTurn: 40000, maxRounds: 3 },
  };
  // The exact object the host hands the plugin: the schema's parsed output.
  const parsed = hostModule.Config(supplied);
  // The trap: as plain data, none of it is visible.
  const rawLooksEmpty =
    typeof parsed.roles.chair.provider !== 'string' && !Number.isSafeInteger(parsed.roles.chair.maxTokens);
  // …and this is what `loadConfig` now actually does with it.
  const loaded = await toolModule.loadConfig({ fiber: { config: parsed } });
  const byId = Object.fromEntries(loaded.roles.map((role) => [role.id, role]));
  volatileDecodeOk =
    rawLooksEmpty &&
    byId.chair.provider === 'example-provider' &&
    byId.chair.model === 'demo-model-a' &&
    byId.chair.maxTokens === 40000 &&
    byId.mentorA.maxTokens === 40000 &&
    byId.mentorB.provider === 'alternate-provider' &&
    byId.mentorB.maxTokens === 40000 &&
    loaded.defaults.maxTokensPerTurn === 40000 &&
    loaded.defaults.maxRounds === 3;
  volatileDecodeDetail = JSON.stringify({
    rawLooksEmpty,
    chair: byId.chair && { provider: byId.chair.provider, model: byId.chair.model, maxTokens: byId.chair.maxTokens },
    mentorB: byId.mentorB && { provider: byId.mentorB.provider, maxTokens: byId.mentorB.maxTokens },
    defaults: loaded.defaults,
  });
} catch (e) {
  volatileDecodeDetail = String(e.message || e);
}
checks.push({
  role: 'loadConfig reads the configured values through the volatile wrappers',
  ok: volatileDecodeOk,
  error: volatileDecodeOk ? undefined : volatileDecodeDetail,
});

// 11. Stop-reason wording. `max-tokens` and `aborted` each name a symptom, not a
//     cause, and the cases they hide need opposite fixes: a budget spent on
//     thinking vs a truncated answer; a genuine abort vs a model that has simply
//     become several times slower than usual. The message must carry the numbers
//     that separate them.
let stopReasonOk = false;
let stopReasonDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const describe = toolModule.describeStopReason;
  const cases = {
    // Budget consumed before any visible text — the reasoning signature.
    starved: describe('max-tokens', { provider: 'example-provider', model: 'demo-model-b', maxTokens: 40000, producedChars: 0 }),
    truncated: describe('max-tokens', { provider: 'example-provider', model: 'demo-model-b', maxTokens: 40000, producedChars: 900 }),
    // Simulate a 15-minute deadline with five minutes spent on earlier stages.
    slowAbort: describe('aborted', {
      provider: 'example-provider',
      model: 'demo-model-b',
      ms: 600000,
      producedChars: 3000,
      deadlineMs: 900000,
      meetingElapsedMs: 300000,
    }),
    quickAbort: describe('aborted', { provider: 'y', model: 'z', ms: 4000, producedChars: 10, deadlineMs: 900000 }),
    other: describe('failed', { provider: 'a', model: 'b', diagnostic: 'boom' }),
  };
  stopReasonOk =
    cases.starved.includes('40000') &&
    cases.starved.includes('推理') &&
    !cases.starved.includes('被截断') &&
    cases.truncated.includes('被截断') &&
    // The abort message must name the deadline, the elapsed time, the output,
    // and the fact that the budget is shared across the whole meeting (which is
    // what makes the later stages the ones that get cut).
    cases.slowAbort.includes('deadlineMs=900000') &&
    cases.slowAbort.includes('600') &&
    cases.slowAbort.includes('3000') &&
    cases.slowAbort.includes('300') &&
    cases.slowAbort.includes('整场会议共用') &&
    cases.slowAbort.includes('变慢') &&
    // A quick abort must not be told it is a slow-model problem.
    !cases.quickAbort.includes('变慢') &&
    cases.quickAbort.includes('deadlineMs=900000') &&
    cases.other.includes('failed') &&
    cases.other.includes('boom');
  stopReasonDetail = JSON.stringify(cases);
} catch (e) {
  stopReasonDetail = String(e.message || e);
}
checks.push({
  role: 'stop reasons explain themselves (limit, elapsed, output size)',
  ok: stopReasonOk,
  error: stopReasonOk ? undefined : stopReasonDetail,
});

// 12. The installer check runs independently in verify-compat.mjs.

// 13. 失败分类与重试原语。这一段决定"导师无响应"时用户看到的
//     是一句可执行的建议，还是一片沉默。覆盖以下错误类型：
//     代理抖动、限流、中转站 502、密钥过期、模型名写错、输出超长、被取消。
let retryPrimitivesOk = false;
let retryPrimitivesDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const classify = toolModule.classifyFailure;
  const candidateFor = toolModule.candidateFor;
  const fatalFixHint = toolModule.fatalFixHint;
  const backoff = toolModule.backoffMs;

  const cases = {
    timeout: classify({ timedOut: true }),
    reset: classify({ message: 'read ECONNRESET at TLSWrap' }),
    rate: classify({ message: 'HTTP 429 too many requests' }),
    upstream: classify({ message: 'status 502 bad gateway' }),
    auth: classify({ message: 'HTTP 401 unauthorized' }),
    badReq: classify({ message: 'status 404 model not found' }),
    maxTokens: classify({ stopReason: 'max-tokens' }),
    aborted: classify({ stopReason: 'aborted' }),
    unknown: classify({ message: 'boom' }),
  };

  const routeDenied = classify({ message: 'child LLM route "p/m" is not allowed for this Session' });
  const presetBroken = classify({ message: 'subagent provider "spawn" does not support independent agent presets' });
  const noPresetSvc = classify({ message: 'PRESET_UNAVAILABLE: agent-presets service is not registered' });

  retryPrimitivesOk =
    cases.timeout.retryable === true && cases.timeout.kind === 'timeout' &&
    cases.reset.retryable === true && cases.reset.kind === 'network' && cases.reset.advice.includes('代理') &&
    cases.rate.retryable === true && cases.rate.kind === 'rate-limit' &&
    cases.upstream.retryable === true && cases.upstream.kind === 'upstream' &&
    cases.auth.retryable === false && cases.auth.kind === 'auth' &&
    cases.badReq.retryable === false && cases.badReq.kind === 'bad-request' &&
    cases.maxTokens.retryable === false && cases.maxTokens.advice.includes('maxTokens') &&
    cases.aborted.retryable === false &&
    cases.unknown.retryable === false && cases.unknown.advice.includes('boom') &&
    routeDenied.kind === 'route-denied' && routeDenied.retryable === false &&
    presetBroken.kind === 'preset' && presetBroken.retryable === false &&
    noPresetSvc.kind === 'preset' &&
    fatalFixHint('route-denied', '').includes('设置 → 子代理') &&
    fatalFixHint('preset', 'zuhui-producer').includes('zuhui-producer') &&
    backoff(1, 2000) === 2000 && backoff(2, 2000) === 4000 && backoff(9, 2000) === 30000;
  // 一条角色只有一条路由：没有备用模型链，也没有「悄悄换成父 agent 路由」的第二候选。
  const single = candidateFor({ id: 'mentorB', provider: 'p', model: 'm', agentPreset: 'zuhui-reviewer' });
  const inherited = candidateFor({ id: 'mentorB', provider: '', model: '' });
  retryPrimitivesOk = retryPrimitivesOk &&
    single.provider === 'p' && single.model === 'm' && single.label === 'p/m' &&
    inherited.provider === '' && inherited.model === '' && inherited.label === '默认/默认';
  retryPrimitivesDetail = JSON.stringify({ cases, single, inherited });
} catch (e) {
  retryPrimitivesDetail = String(e.message || e);
}
// Abort-not-fallback: a role that cannot run must stop the WHOLE meeting with a
// reason, not quietly continue on another route. This asserts the two visible
// halves of that promise: the record gets a `fatal`, sibling calls get aborted,
// and the transcript header says why + how to fix it.
let fatalOk = false;
let fatalDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const aborted = [];
  const record = { stages: [], errors: [], fatal: undefined, abort: () => aborted.push(1) };
  const roleObj = { id: 'mentorB', name: '评审导师', agentPreset: 'zuhui-reviewer' };
  const candidateObj = toolModule.candidateFor({ provider: 'p', model: 'm' });
  const first = toolModule.failMeeting(record, {
    role: roleObj, stageName: 'review', round: 1, candidate: candidateObj,
    verdict: toolModule.classifyFailure({ message: 'child LLM route "p/m" is not allowed for this Session' }),
    log: [{ candidate: 'p/m', kind: 'route-denied', ms: 12, note: '路由未登记' }],
  });
  const second = toolModule.failMeeting(record, {
    role: roleObj, stageName: 'review', round: 1, candidate: candidateObj,
    verdict: toolModule.classifyFailure({ message: 'boom' }),
    log: [],
  });
  const block = toolModule.failureStatusBlock({ ...record, recordPath: 'example.json' });
  const soft = toolModule.failureStatusBlock({
    stages: [{ role: 'mentorA', stage: 'answer', round: 1, ok: false }],
    errors: [{ role: 'mentorA', stage: 'answer', round: 1, message: 'x' }],
  });
  fatalOk =
    first.ok === false && second.ok === false &&
    record.fatal !== undefined && record.fatal.kind === 'route-denied' &&
    record.fatal.agentPreset === 'zuhui-reviewer' &&
    record.fatal.stage === 'review' && record.fatal.round === 1 &&
    record.errors.length === 2 &&
    aborted.length === 1 &&
    block.includes('本场已中止') && block.includes('zuhui-reviewer') && block.includes('p/m') &&
    block.includes('设置 → 子代理') && !block.includes('本场有角色未完成') &&
    soft.includes('本场有角色未完成') && !soft.includes('本场已中止');
  fatalDetail = JSON.stringify({ fatal: record.fatal, errors: record.errors.length, aborted: aborted.length });
} catch (e) {
  fatalDetail = String(e.message || e);
}
checks.push({
  role: 'a role that cannot run aborts the whole meeting with reason + fix (no fallback)',
  ok: fatalOk,
  error: fatalOk ? undefined : fatalDetail,
});

checks.push({
  role: 'failure classification + retry primitives (timeout/net/429/5xx/auth/parse/route-denied/preset)',
  ok: retryPrimitivesOk,
  error: retryPrimitivesOk ? undefined : retryPrimitivesDetail,
});

// 14. 断点续跑的缓存键。这里唯一的失败模式是"撞键"：把上一场的
//     结论当成本场的。五个维度任意一个变化都必须换键，所以逐个维度单独验。
let cacheKeyOk = false;
let cacheKeyDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const cacheKey = toolModule.cacheKey;
  const routeFor = toolModule.routeFor;
  const resumeArgsFrom = toolModule.resumeArgsFrom;

  const base = { stage: 'review', round: 1, roleId: 'mentorB', route: 'p/m', prompt: 'hello' };
  const k0 = cacheKey(base);
  const differs = (patch) => cacheKey(Object.assign({}, base, patch)) !== k0;

  const cand = { provider: 'p', model: 'm', label: 'p/m' };
  const routeA = routeFor({ persona: 'x', maxTokens: 100, reasoningEffort: '' }, cand);
  const routeB = routeFor({ persona: 'y', maxTokens: 100, reasoningEffort: '' }, cand);
  const routeC = routeFor({ persona: 'x', maxTokens: 200, reasoningEffort: '' }, cand);
  const routeD = routeFor({ persona: 'x', maxTokens: 100, reasoningEffort: 'low' }, cand);

  const resumed = resumeArgsFrom({
    topic: 'T',
    args: { materials: 'MAT', maxRounds: 2, peers: ['chair', 'mentorA'] },
  });
  const emptyResume = resumeArgsFrom(null);

  cacheKeyOk =
    k0.length === 16 &&
    cacheKey(base) === k0 &&
    differs({ stage: 'respond' }) &&
    differs({ round: 2 }) &&
    differs({ roleId: 'mentorA' }) &&
    differs({ route: 'q/n' }) &&
    differs({ prompt: 'hello ' }) &&
    routeA !== routeB && routeA !== routeC && routeA !== routeD &&
    resumed.topic === 'T' && resumed.materials === 'MAT' && resumed.maxRounds === 2 &&
    Array.isArray(resumed.peers) && resumed.peers.length === 2 &&
    emptyResume.topic === '' && emptyResume.materials === '' && emptyResume.maxRounds === undefined;
  cacheKeyDetail = JSON.stringify({ k0, routeA, routeB, resumed });
} catch (e) {
  cacheKeyDetail = String(e.message || e);
}
checks.push({
  role: 'resume cache key separates stage/round/role/route/prompt + restores args',
  ok: cacheKeyOk,
  error: cacheKeyOk ? undefined : cacheKeyDetail,
});

// 15. 补丁式修订。锚点匹配必须逐字；找不到就跳过而不是模糊替换；
//     replace 为空等于删除；模型无视契约直接给 revisedAnswer 时整段采用。
let revPatchOk = false;
let revPatchDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const applyPatches = toolModule.applyPatches;
  const revisedFrom = toolModule.revisedFrom;

  const prev = '第一段：方法。\n第二段：数据。\n第三段：结论。';
  const one = applyPatches(prev, [{ anchor: '第二段：数据。', replace: '第二段：数据（已扩充）。' }], '');
  const miss = applyPatches(prev, [{ anchor: '不存在的段落', replace: 'X' }], '');
  const del = applyPatches(prev, [{ anchor: '第三段：结论。', replace: '' }], '');
  const app = applyPatches(prev, [], '第四段：新增。');
  const full = revisedFrom(prev, { revisedAnswer: '  整体重写  ' });
  const fallback = revisedFrom(prev, { patches: [{ anchor: '不存在的段落', replace: 'X' }] });
  const patched = revisedFrom(prev, { patches: [{ anchor: '第一段：方法。', replace: '第一段：方法（改）。' }] });

  revPatchOk =
    one.applied === 1 && one.text.includes('数据（已扩充）') && !one.text.includes('第二段：数据。\n') &&
    miss.applied === 0 && miss.skipped.length === 1 && miss.text === prev &&
    del.applied === 1 && !del.text.includes('第三段') &&
    app.applied === 0 && app.text.includes('第四段：新增。') &&
    full.mode === 'full-rewrite' && full.text === '整体重写' &&
    fallback.text === prev && fallback.skipped.length === 1 &&
    patched.applied === 1 && patched.text.includes('第一段：方法（改）');
  revPatchDetail = JSON.stringify({ one, miss, del, app });
} catch (e) {
  revPatchDetail = String(e.message || e);
}
checks.push({ role: 'patch revision: anchor-exact, skip-not-fuzzy, empty=delete, full-rewrite fallback', ok: revPatchOk, error: revPatchOk ? undefined : revPatchDetail });

// 16. 阶段预算。chair 被压低、answer 不被压、未知阶段原样返回。
let budgetOk = false;
let budgetDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const tokenBudgetFor = toolModule.tokenBudgetFor;
  budgetOk =
    tokenBudgetFor('chair', 4000, 4000) === 4000 &&
    tokenBudgetFor('answer', 4000, 4000) === 4000 &&
    tokenBudgetFor('review', 4000, 4000) === 4000 &&
    tokenBudgetFor('chair', 800, 4000) === 800 &&
    tokenBudgetFor('chair', 40000, 40000) === 4000 &&
    tokenBudgetFor('review', 12000, 4000) === 12000 &&
    tokenBudgetFor('review', 40000, 40000) === 16000 &&
    tokenBudgetFor('respond', 40000, 40000) === 16000 &&
    tokenBudgetFor('summary', 40000, 40000) === 12000 &&
    tokenBudgetFor('unknown', 4000, 4000) === 4000 &&
    tokenBudgetFor('answer', 0, 2000) === 2000;
  budgetDetail = JSON.stringify({ chair: tokenBudgetFor('chair', 4000, 4000), review: tokenBudgetFor('review', 40000, 40000) });
} catch (e) {
  budgetDetail = String(e.message || e);
}
checks.push({ role: 'stage token limits respect lower settings and allow longer reviews', ok: budgetOk, error: budgetOk ? undefined : budgetDetail });

// 17. 主席焦点块：全空返回空串（这样 join_lines 会跳过它）。
let focusOk = false;
let focusDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const block = toolModule.chairFocusBlock;
  const empty = block('', [], []);
  const withRisks = block('改写后议题', ['焦点A'], ['易错B']);
  focusOk =
    empty === '' &&
    withRisks.includes('改写后议题') && withRisks.includes('焦点A') && withRisks.includes('易错B');
  focusDetail = JSON.stringify({ empty, withRisks });
} catch (e) {
  focusDetail = String(e.message || e);
}
checks.push({ role: 'chair focus block is empty-safe and carries focus + risks', ok: focusOk, error: focusOk ? undefined : focusDetail });

// 18. 时间线。它必须：跳过 summary-start 占位、给缓存命中单独标记、
//     失败段用不同标记、对缺字段宽容。
let timelineOk = false;
let timelineDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const timelineLines = toolModule.timelineLines;

  const record = {
    stages: [
      { stage: 'summary-start', round: 0, role: '-' },
      { stage: 'chair', round: 0, role: 'chair', roleName: '会议主持', ok: true, ms: 55200, parsed: { restated: 'R', focusPoints: ['F1'] } },
      { stage: 'answer', round: 0, role: 'mentorA', roleName: '方案导师', ok: true, ms: 0, cached: true, parsed: { answer: 'A' } },
      { stage: 'review', round: 1, role: 'mentorB', roleName: '评审导师', ok: false, ms: 600000, parsed: undefined },
    ],
  };

  const lines = timelineLines(record);
  const joined = lines.join('\n');
  timelineOk =
    lines.length > 4 &&
    !joined.includes('summary-start') &&
    joined.includes('55.2s') &&
    joined.includes('缓存命中') &&
    joined.includes('⏱️') &&
    timelineLines({}).length === 0 &&
    timelineLines(null).length === 0;
  timelineDetail = JSON.stringify(lines);
} catch (e) {
  timelineDetail = String(e.message || e);
}
checks.push({ role: 'timeline lines skip placeholders, mark cache hits and failures', ok: timelineOk, error: timelineOk ? undefined : timelineDetail });

// 19. TOOL_SYNC_VERSION is a legacy marker: it used to pin the removed preset
//     fork to this build. There is no second implementation to compare any more,
//     so only assert the export stays a usable positive integer.
let syncOk = false;
let syncDetail;
try {
  const hostModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  syncOk = Number.isSafeInteger(hostModule.TOOL_SYNC_VERSION) && hostModule.TOOL_SYNC_VERSION > 0;
  syncDetail = JSON.stringify({ hostVersion: hostModule.TOOL_SYNC_VERSION });
} catch (e) {
  syncDetail = String(e.message || e);
}
checks.push({ role: 'TOOL_SYNC_VERSION stays a positive integer (legacy marker)', ok: syncOk, error: syncOk ? undefined : syncDetail });

// 19b. 子 agent 入口：宿主 0.2.2 移除了 `subagents.start(provider, request)`，只留
// `startActivation(spec)`。旧调用在运行期才炸（且炸在会议中途），所以在这里静态钉住：
// 构建产物必须调 startActivation，不许再出现旧的 start( 调用。
let subagentApiOk = false;
let subagentApiDetail;
try {
  const files = [
    ['lib/tool.js', await readFile(join(rootDir, 'lib/tool.js'), 'utf8')],
  ];
  const problems = [];
  for (const [label, text] of files) {
    if (!/startActivation\s*\(/.test(text)) problems.push(`${label}: no startActivation( call`);
    if (/subagents\s*\.\s*start\s*\(/.test(text)) problems.push(`${label}: still calls the removed subagents.start(`);
  }
  subagentApiOk = problems.length === 0;
  subagentApiDetail = problems.join('; ');
} catch (e) {
  subagentApiDetail = String(e.message || e);
}
checks.push({ role: 'subagent entry is startActivation(spec) in the host build', ok: subagentApiOk, error: subagentApiOk ? undefined : subagentApiDetail });

// 19c. 交给 startActivation 的 parent 必须是宿主给的活 agent。会议为了后台运行会把 exec
// 收缩成替身，一旦收缩时把 agent 一起换掉，宿主那句 `agents.get(parent.id) === parent`
// 就永远不成立，每次派单都在 1ms 内失败（"requires the exact live parent agent"）。
let liveParentOk = false;
let liveParentDetail;
try {
  const toolModule = await import(new URL('../lib/tool.js', import.meta.url).href);
  const liveAgent = { id: 'agent-live', session: { header: { cwd: 'example-workspace' } } };
  const kept = toolModule.stableExec({ agent: liveAgent, callId: 'c1', name: 'zuhui' });
  const stub = toolModule.stableExec(undefined);
  liveParentOk =
    kept.agent === liveAgent &&
    stub.agent !== liveAgent &&
    stub.agent.session.header.cwd === process.cwd();
  liveParentDetail = JSON.stringify({ keepsIdentity: kept.agent === liveAgent, stubCwd: stub.agent.session.header.cwd });
} catch (e) {
  liveParentDetail = String(e.message || e);
}
checks.push({ role: 'the exec handed to startActivation keeps the live parent agent', ok: liveParentOk, error: liveParentOk ? undefined : liveParentDetail });

const failures = [];
for (const c of checks) {
  if (c.nodeCheck && c.nodeCheck !== 'pass') failures.push({ file: c.file, status: c.nodeCheck });
  if (c.ok === false) failures.push({ check: c.role });
}
const allPass = failures.length === 0;

console.log(JSON.stringify({ allPass, checks, failures }, null, 2));
process.exit(allPass ? 0 : 1);
