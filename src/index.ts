/**
 * Host entry for the Zuhui meeting plugin. The browser module in src/client
 * edits the volatile Config fields via DSH. Roles reference provider IDs and
 * the host resolves credentials. Tools and the optional /zuhui skill share
 * this entry. Installing the bundle does not add agent presets.
 * @module zuhui-plugin
 */

import { writeFileSync } from 'node:fs'
import type { Context } from '@deepseek-ai/cordis'
import z, { type Schema } from '@deepseek-ai/schemastery'
import { apply as registerZuhuiTool, DEFAULT_PERSONAS, ROLE_TEMPLATES } from './tool.js'
import { registerZuhuiSkill } from './skill.js'

/** Stable Cordis plugin name (the id the cordis.patch.yml row registers). */
export const name = 'zuhui-plugin'

/** Registration needs tools at startup and subagents during each role turn. */
export const inject = ['tools', 'subagents']

/** Durable settings namespace serving as the pairing key for Host + card. */
export const ZUHUI_NS = 'zuhui'

/**
 * 内置角色人设（chair / mentorA / mentorB）。
 *
 * 这里只转导出，不保留副本：运行期回退、设置表单的 schema 默认值、以及这个公开
 * 导出必须是同一份文本。此前 index.ts 另存过一份独立维护的 prompt 副本，而实际
 * 生效的一直是 tool.ts 那份——两份分开维护，就存在「表单显示的预设」与「真正运行
 * 的人设」走样的空间（`verify-host.mjs` 会断言九组 style×role 人设非空且互不相同）。
 */
export { DEFAULT_PERSONAS }

/**
 * Reliable model parameter presets per role. Values are *suggestions*; an
 * empty provider/model is the no-override default. `reasoningEffort` and
 * `maxTokens` are optional tuning.
 */
export interface RoleConfig {
  /** Whether this role participates; empty badges count as disabled affects the meeting. */
  enabled: boolean
  /** Optional display name; empty keeps the built-in template name (e.g. 「方案导师」). */
  name?: string
  /**
   * Role kind: 'producer' = 方案导师 (produces & revises), 'reviewer' = 评审导师
   * (item-by-item review, may propose a full alternative). Empty keeps the
   * built-in template kind (chair=producer-style placeholder, mentorA=producer,
   * mentorB=reviewer, extra=producer unless overridden).
   */
  roleKind?: string
  /** Provider id referencing a profile-global provider; empty = no override. */
  provider: string
  /** Model id within that provider; empty = no override. */
  model: string
  /** Human-readable persona / system-prompt hint shown to the model. */
  persona: string
  /** Optional max output tokens for this role's turns. */
  maxTokens?: number
  /**
   * Optional reasoning budget for reasoning-capable models (a free-form
   * suggestion string; empty means "no override").
   */
  reasoningEffort?: string
  /**
   * 该角色子代理使用的 agent preset id（填本部署里已有的 preset）。空字符串
   * = 不指定，子代理继承本会话的 preset。没有备用模型字段：一个角色只有一条
   * 路由，失败就中止整场——悄悄换成另一个模型只会产出假共识。
   */
  agentPreset?: string
}

/** Role keys of the built-in roles plus any user-added extras. */
export type RoleKey = 'chair' | 'mentorA' | 'mentorB'

/** One user-added extra role (name persisted as its own component). */
export interface ExtraRoleConfig extends RoleConfig {
  name: string
}

/** Meeting-level defaults surfaced on the card. */
export interface MeetingDefaults {
  /** Max convergence rounds (hard ceiling enforced by the tool at 4). */
  maxRounds: number
  /** Per-meeting wall-clock budget in ms before escalation. */
  deadlineMs: number
  /** Default cap on tokens per model turn. */
  maxTokensPerTurn: number
  /** 角色人设风格：neutral / authentic / fantasy。 */
  personaStyle: 'neutral' | 'authentic' | 'fantasy'
  /** 每条现场记录原始文本截断上限；0 = 不截断。 */
  transcriptLimit: number
  /** 提示词里引用方案/最终回答的字符上限；0 = 不截断。 */
  promptClipChars: number
  /** 单次调用的独立超时（毫秒）；0 = 关闭（只受 deadlineMs 约束）。 */
  perCallTimeoutMs: number
  /** 单模型可重试失败的重试次数。 */
  maxRetries: number
  /** 重试退避基数（毫秒）。 */
  retryBackoffMs: number
  /** 主席与初稿的调度方式：concurrent=并行（默认，省一段）；separate=先主席后初稿。 */
  chairMode: 'concurrent' | 'separate'
}

/** Resolved value of the `zuhui` namespace (schema defaults first). */
export interface ZuhuiConfig {
  roles: {
    chair: RoleConfig
    mentorA: RoleConfig
    mentorB: RoleConfig
  }
  extraRoles: ExtraRoleConfig[]
  meeting: MeetingDefaults
}

/**
 * Mark one leaf as user-editable for the desktop's auto-generated settings form.
 *
 * `@deepseek-ai/dsh-settings` reads this entry's fiber `Config`
 * schema and exposes only paths carrying the `volatile` meta, which is what
 * schemastery's `volatile()` writes.
 *
 * The call is guarded on purpose. A plugin linked into a profile is resolved
 * through its real path, so its own `node_modules` wins over the host's; a
 * stale local schemastery (the CLI-era 3.18.2 predates `volatile`) would
 * otherwise throw at module load and take the entire plugin down. Degrading to
 * a plain leaf keeps the plugin loadable there: the meeting tool and its
 * built-in defaults still work, only form editability is lost. Install with
 * schemastery >= 3.18.4 for the editable form.
 */
const vol = <T>(schema: T): T => {
  const fn = (schema as { volatile?: () => unknown }).volatile
  return typeof fn === 'function' ? (fn.call(schema) as T) : schema
}

/**
 * One role's schema.
 *
 * `provider` / `model` / `reasoningEffort` stay empty on purpose: empty means
 * "no override", i.e. fall back to the DSH default model.
 *
 * `persona` defaults empty by design: the effective persona is resolved
 * at meeting time from the `meeting.personaStyle` preset by `src/tool.ts`
 * `personaFor` / `builtinRoles`. A blank persona field means "use the preset
 * persona of the selected 角色人设风格"; only a non-empty, non-preset value is
 * treated as the user's own persona override scripts.
 */
const roleSchema = (template: (typeof ROLE_TEMPLATES)[number]): Schema<RoleConfig> =>
  z.object({
    /** Display name; the preset name until the user overrides it. */
    name: vol(z.string().default(template.name)),
    /** 'producer' (方案导师) or 'reviewer' (评审导师). */
    roleKind: vol(z.string().default(template.roleKind)),
    enabled: vol(z.boolean().default(true)),
    provider: vol(z.string().default('')),
    model: vol(z.string().default('')),
    persona: vol(z.string().default('')),
    // No default on purpose. A default here is always present in the parsed
    // config, so it would shadow the meeting-level `maxTokensPerTurn` and make
    // that field silently do nothing. Blank means "inherit the meeting value".
    maxTokens: vol(z.number().step(1).min(1)),
    reasoningEffort: vol(z.string().default('')),
    agentPreset: vol(z.string().default(template.preset)),
  })

const templateOf = (id: (typeof ROLE_TEMPLATES)[number]['id']) => {
  const found = ROLE_TEMPLATES.find((template) => template.id === id)
  if (found === undefined) throw new Error(`zuhui: no built-in role template for "${id}"`)
  return found
}

/**
 * Extra-role schema = role + a required display name. Built explicitly (rather
 * than extending `RoleSchema`) because this schemastery build exposes `extend`
 * only as a static resolver-registrar, not as an instance/object combinator.
 *
 * Deliberately NOT volatile: schemastery rejects a volatile leaf under an array
 * element (`$.extraRoles.*.enabled`) as "not a fixed object path", and the whole
 * schema then refuses to resolve — which would break the desktop settings form
 * and every config read. Extra roles therefore stay configurable through the
 * profile's `cordis.patch.yml` row config rather than the auto-generated form.
 */
const ExtraRoleSchema: Schema<ExtraRoleConfig> = z.object({
  enabled: z.boolean().default(true),
  /** 'producer' (方案导师) or 'reviewer' (评审导师); empty defaults to producer. */
  roleKind: z.string().default(''),
  provider: z.string().default(''),
  model: z.string().default(''),
  persona: z.string().default(''),
  maxTokens: z.number().step(1).min(1).default(4000),
  reasoningEffort: z.string().default(''),
  name: z.string(),
})

/** Schema resolving the `zuhui` namespace; also what the settings form renders. */
export const Config: Schema<ZuhuiConfig> = z.object({
  roles: z.object({
    chair: roleSchema(templateOf('chair')),
    mentorA: roleSchema(templateOf('mentorA')),
    mentorB: roleSchema(templateOf('mentorB')),
  }),
  extraRoles: z.array(ExtraRoleSchema).default([]),
  meeting: z.object({
    maxRounds: vol(z.number().step(1).min(1).max(4).default(2)),
    deadlineMs: vol(z.number().step(1).min(30000).default(1800000)),
    maxTokensPerTurn: vol(z.number().step(1).min(256).default(4000)),
    /** 角色人设风格：决定三个角色的预设人设与语气。 */
    personaStyle: vol(z.union([z.const('neutral'), z.const('authentic'), z.const('fantasy')]).default('neutral')),
    /** 每条现场记录的原始文本截断上限；0 = 不截断。 */
    transcriptLimit: vol(z.number().step(1).min(0).default(20000)),
    /** 提示词里引用方案/最终回答的字符上限；0 = 不截断。 */
    promptClipChars: vol(z.number().step(1).min(0).default(30000)),
    /** 单次调用的独立超时；0 = 关闭（只受 deadlineMs 约束）。 */
    perCallTimeoutMs: vol(z.number().step(1).min(0).default(360000)),
    /** 单模型可重试失败的重试次数。 */
    maxRetries: vol(z.number().step(1).min(0).max(5).default(2)),
    /** 退避基数（毫秒）。 */
    retryBackoffMs: vol(z.number().step(1).min(0).default(2000)),
    /** 主席与初稿的调度方式：concurrent=并行（默认，省一段）；separate=先主席后初稿。 */
    chairMode: vol(z.union([z.const('concurrent'), z.const('separate')]).default('concurrent')),
  }),
})

/**
 * Deployment defaults from the cordis row (`config`) overlay schema defaults;
 * a publishable profile ships NO row config, so this equals the schema
 * defaults in practice. Provided here so an operator can still seed defaults
 * through a profile's own cordis patch without touching the schema.
 */
export const DEFAULT_CONFIG: ZuhuiConfig = {
  roles: {
    chair: { enabled: true, provider: '', model: '', persona: '', maxTokens: 4000, agentPreset: '' },
    mentorA: { enabled: true, provider: '', model: '', persona: '', maxTokens: 4000, agentPreset: '' },
    mentorB: { enabled: true, provider: '', model: '', persona: '', maxTokens: 4000, agentPreset: '' },
  },
  extraRoles: [],
  meeting: { maxRounds: 2, deadlineMs: 1800000, maxTokensPerTurn: 4000, personaStyle: 'neutral', transcriptLimit: 20000, promptClipChars: 30000, perCallTimeoutMs: 360000, maxRetries: 2, retryBackoffMs: 2000, chairMode: 'concurrent' },
}

// Cross-field validation the old schema-based settings write used
// (`validateConfig`) is no longer wired: the desktop's auto-generated
// settings form validates through the exported `Config` schema, which already
// requires `extraRoles[].name` (no default), so a name-less extra role cannot
// be written.

/**
 * Mount the host half.
 * @param ctx - plugin context.
 * @param _rawConfig - deployment defaults from the cordis row.
 */
export function apply(ctx: Context, _rawConfig: Partial<ZuhuiConfig>): void {
  // DSH exposes volatile Config fields in the settings form. Each meeting
  // reads the current row configuration, even when the settings UI is absent.
  trace('zuhui: apply entered (host boot)')

  // Profiles without a skill registry can still use the meeting tools.
  try {
    const registered = registerZuhuiSkill(ctx, process.env.ZUHUI_TRACE?.trim() ? trace : undefined)
    trace(`zuhui: /zuhui skill registration ${registered ? 'done' : 'deferred (no skills service yet)'}`)
  } catch {
    trace('zuhui: /zuhui skill registration failed')
  }

  // A delayed tools service is handled by the injection gate below.
  const tools = (ctx as Context & { tools?: { register?: (spec: unknown) => unknown } }).tools
  if (typeof tools?.register === 'function') {
    trace('zuhui: ctx.tools.register present — registering tool directly')
    try {
      registerZuhuiTool(ctx, _rawConfig)
      trace('zuhui: registerZuhuiTool completed without throwing')
    } catch (err) {
      trace('zuhui: registerZuhuiTool failed')
      throw err
    }
  } else {
    trace('zuhui: ctx.tools.register missing')
    ctx.inject(['tools'], () => {
      trace('zuhui: ctx.inject(["tools"]) fired — registering via gate')
      registerZuhuiTool(ctx, _rawConfig)
    })
  }

  if (!process.env.ZUHUI_TRACE?.trim()) return

  // Scope updates can settle asynchronously. Trace only Zuhui's visibility.
  const probe = (phase: string): void => {
    try {
      const probeTools = (ctx as Context & {
        tools?: {
          get?: (name: string, scope?: unknown) => unknown
          schemas?: (scope?: unknown) => { name: string }[]
        }
      }).tools
      const resolved = Boolean(probeTools?.get?.('zuhui'))
      const names = (probeTools?.schemas ? probeTools.schemas(undefined).map((s: { name: string }) => s.name) : [])
      trace(`zuhui: probe[${phase}] get('zuhui')=${resolved} schemasContainsZuhui=${names.includes('zuhui')}`)
    } catch {
      trace(`zuhui: read-back probe[${phase}] failed`)
    }
  }
  probe('sync')
  setTimeout(() => probe('deferred'), 0)
  setTimeout(() => probe('settled'), 250)
}

// Logging is opt-in. ZUHUI_TRACE is the path to a local diagnostic file.
function trace(line: string): void {
  const file = process.env.ZUHUI_TRACE?.trim()
  if (!file) return
  try {
    writeFileSync(file, `${new Date().toISOString()} ${line}\n`, { flag: 'a', mode: 0o600 })
  } catch {
    /* tracing must never break plugin boot */
  }
}
