/**
 * Host entry for the Zuhui meeting plugin. The browser module in src/client
 * edits the volatile Config fields via DSH. Roles reference provider IDs and
 * the host resolves credentials. Tools and the optional /zuhui skill share
 * this entry. Installing the bundle does not add agent presets.
 * @module zuhui-plugin
 */
import type { Context } from '@deepseek-ai/cordis';
import { type Schema } from '@deepseek-ai/schemastery';
import { DEFAULT_PERSONAS } from './tool.js';
/** Stable Cordis plugin name (the id the cordis.patch.yml row registers). */
export declare const name = "zuhui-plugin";
/** Registration needs tools at startup and subagents during each role turn. */
export declare const inject: string[];
/** Durable settings namespace serving as the pairing key for Host + card. */
export declare const ZUHUI_NS = "zuhui";
/**
 * 内置角色人设（chair / mentorA / mentorB）。
 *
 * 这里只转导出，不保留副本：运行期回退、设置表单的 schema 默认值、以及这个公开
 * 导出必须是同一份文本。此前 index.ts 另存过一份独立维护的 prompt 副本，而实际
 * 生效的一直是 tool.ts 那份——两份分开维护，就存在「表单显示的预设」与「真正运行
 * 的人设」走样的空间（`verify-host.mjs` 会断言九组 style×role 人设非空且互不相同）。
 */
export { DEFAULT_PERSONAS };
/**
 * Reliable model parameter presets per role. Values are *suggestions*; an
 * empty provider/model is the no-override default. `reasoningEffort` and
 * `maxTokens` are optional tuning.
 */
export interface RoleConfig {
    /** Whether this role participates; empty badges count as disabled affects the meeting. */
    enabled: boolean;
    /** Optional display name; empty keeps the built-in template name (e.g. 「方案导师」). */
    name?: string;
    /**
     * Role kind: 'producer' = 方案导师 (produces & revises), 'reviewer' = 评审导师
     * (item-by-item review, may propose a full alternative). Empty keeps the
     * built-in template kind (chair=producer-style placeholder, mentorA=producer,
     * mentorB=reviewer, extra=producer unless overridden).
     */
    roleKind?: string;
    /** Provider id referencing a profile-global provider; empty = no override. */
    provider: string;
    /** Model id within that provider; empty = no override. */
    model: string;
    /** Human-readable persona / system-prompt hint shown to the model. */
    persona: string;
    /** Optional max output tokens for this role's turns. */
    maxTokens?: number;
    /**
     * Optional reasoning budget for reasoning-capable models (a free-form
     * suggestion string; empty means "no override").
     */
    reasoningEffort?: string;
    /**
     * 该角色子代理使用的 agent preset id（填本部署里已有的 preset）。空字符串
     * = 不指定，子代理继承本会话的 preset。没有备用模型字段：一个角色只有一条
     * 路由，失败就中止整场——悄悄换成另一个模型只会产出假共识。
     */
    agentPreset?: string;
}
/** Role keys of the built-in roles plus any user-added extras. */
export type RoleKey = 'chair' | 'mentorA' | 'mentorB';
/** One user-added extra role (name persisted as its own component). */
export interface ExtraRoleConfig extends RoleConfig {
    name: string;
}
/** Meeting-level defaults surfaced on the card. */
export interface MeetingDefaults {
    /** Max convergence rounds (hard ceiling enforced by the tool at 4). */
    maxRounds: number;
    /** Per-meeting wall-clock budget in ms before escalation. */
    deadlineMs: number;
    /** Default cap on tokens per model turn. */
    maxTokensPerTurn: number;
    /** 角色人设风格：neutral / authentic / fantasy。 */
    personaStyle: 'neutral' | 'authentic' | 'fantasy';
    /** 每条现场记录原始文本截断上限；0 = 不截断。 */
    transcriptLimit: number;
    /** 提示词里引用方案/最终回答的字符上限；0 = 不截断。 */
    promptClipChars: number;
    /** 单次调用的独立超时（毫秒）；0 = 关闭（只受 deadlineMs 约束）。 */
    perCallTimeoutMs: number;
    /** 单模型可重试失败的重试次数。 */
    maxRetries: number;
    /** 重试退避基数（毫秒）。 */
    retryBackoffMs: number;
    /** 主席与初稿的调度方式：concurrent=并行（默认，省一段）；separate=先主席后初稿。 */
    chairMode: 'concurrent' | 'separate';
}
/** Resolved value of the `zuhui` namespace (schema defaults first). */
export interface ZuhuiConfig {
    roles: {
        chair: RoleConfig;
        mentorA: RoleConfig;
        mentorB: RoleConfig;
    };
    extraRoles: ExtraRoleConfig[];
    meeting: MeetingDefaults;
}
/** Schema resolving the `zuhui` namespace; also what the settings form renders. */
export declare const Config: Schema<ZuhuiConfig>;
/**
 * Deployment defaults from the cordis row (`config`) overlay schema defaults;
 * a publishable profile ships NO row config, so this equals the schema
 * defaults in practice. Provided here so an operator can still seed defaults
 * through a profile's own cordis patch without touching the schema.
 */
export declare const DEFAULT_CONFIG: ZuhuiConfig;
/**
 * Mount the host half.
 * @param ctx - plugin context.
 * @param _rawConfig - deployment defaults from the cordis row.
 */
export declare function apply(ctx: Context, _rawConfig: Partial<ZuhuiConfig>): void;
