/**
 * Meeting protocol for DSH. The host resolves provider credentials and
 * supplies the tools and subagent services. Meeting records include inputs,
 * role outputs and errors, so treat them as private workspace data.
 */
export declare const name = "zuhui";
export declare const inject: string[];
export type PersonaStyle = 'neutral' | 'authentic' | 'fantasy';
export declare const PERSONA_STYLES: readonly PersonaStyle[];
/** authentic 风格的语气示例，每个数组元素是一条独立短语。 */
export declare const PHRASE_BOOK: readonly string[];
/**
 * 内置角色人设。**唯一真源**：运行期回退与设置表单的 schema 默认值都取自这里，
 * index.ts 只是转导出，不再自己留副本。
 */
export interface Personas {
    chair: string;
    mentorA: string;
    mentorB: string;
    extra: string;
}
export declare const DEFAULT_PERSONAS: Personas;
interface CodeDefaults {
    maxRounds: number;
    deadlineMs: number;
    maxTokensPerTurn: number;
    subagentProvider: string;
    outputDir: string;
    transcriptLimit: number;
    /** 提示词里引用方案/最终回答的字符上限；0 = 不截断。 */
    promptClipChars: number;
    /** 单次子 agent 调用的超时（毫秒）。0 = 关闭单次超时，只受 deadlineMs 约束。 */
    perCallTimeoutMs: number;
    /** 单个候选模型在可重试失败下的重试次数（不含首次）。 */
    maxRetries: number;
    /** 退避基数（毫秒）；第 n 次重试等待 base×2^(n-1)，上限 30 秒。 */
    retryBackoffMs: number;
    /** 主席与初稿的调度方式：concurrent=并行（默认，省一段）；separate=先主席后初稿。 */
    chairMode: string;
}
/** 某一段实际可用的 maxTokens：取 role/会议上限与阶段上限的较小者。 */
export declare function tokenBudgetFor(stage: string, roleMax: number, meetingMax: number): number;
/** 保留给引用早期工具版本标记的调用方。 */
export declare const TOOL_SYNC_VERSION = 6;
interface Role {
    id: string;
    kind: 'chair' | 'peer';
    /** peer 的分工：producer=方案导师（先产出并修订），reviewer=评审导师（逐条点评）。 */
    roleKind: 'producer' | 'reviewer';
    name: string;
    provider: string;
    model: string;
    persona: string;
    enabled: boolean;
    maxTokens: number;
    reasoningEffort?: string;
    subagentProvider?: string;
    /**
     * 子代理使用的 agent preset id（本部署里已有的 preset）。
     * 空字符串 = 不指定 preset，子代理沿用本会话自己的 preset。
     */
    agentPreset?: string;
}
interface Config {
    defaults: Partial<CodeDefaults>;
    roles: Role[];
}
/** 把主席的拆题结果拼成一段可插入提示词的文字；全空时返回空串（join_lines 会跳过）。 */
export declare function chairFocusBlock(restated: string, focusPoints: string[], risks: string[]): string;
export interface Patch {
    anchor: string;
    replace: string;
}
export interface PatchReport {
    /** 成功应用的数量。 */
    applied: number;
    /** 没找到锚点、被跳过的补丁（附原因）。 */
    skipped: {
        anchor: string;
        reason: string;
    }[];
    /** 应用后的正文。 */
    text: string;
    /** 实际生效方式。 */
    mode: 'patch' | 'full-rewrite';
}
/**
 * 把"锚点替换"补丁应用到上一版正文上。
 *
 * 规则刻意保守：
 *   - 锚点必须在正文里**逐字**出现，否则跳过并记录（不做模糊匹配——模糊匹配会把方案改烂）；
 *   - 每个锚点只替换**第一次**出现的位置；
 *   - `replace` 为空串 = 删除该段；
 *   - `append` 非空时追加到末尾。
 *
 * 纯函数、导出以便测试。
 */
export declare function applyPatches(previous: unknown, patches: unknown, append: unknown): PatchReport;
/**
 * 从一次修订的输出里取回新正文。
 *
 * 优先补丁；模型若无视契约直接给了 `revisedAnswer`，就整段采用（向后兼容）。
 * 两条路都走不通（补丁全跳过、又没有 revisedAnswer）时，保留上一版——宁可不改，也不要改坏。
 */
export declare function revisedFrom(previous: unknown, parsed: any): PatchReport;
/** 一次调用的失败归类。纯函数，导出以便 verify-host 断言。 */
export interface FailureVerdict {
    /** 同一候选模型是否值得原样重试。 */
    retryable: boolean;
    kind: 'network' | 'rate-limit' | 'upstream' | 'auth' | 'bad-request' | 'timeout' | 'max-tokens' | 'aborted' | 'route-denied' | 'preset' | 'parse' | 'breaker' | 'unknown';
    /** 给用户看的一句话：是什么 + 下一步做什么。 */
    advice: string;
}
/**
 * 把一个失败归类成「能不能重试 + 是什么 + 该怎么办」。
 *
 * `timedOut` 优先：那是我们自己掐的表，比任何字符串都准。
 * 其次看宿主给的结构化 stopReason，最后才在错误文本里找线索。
 *
 * 纯函数、导出以便测试：这里的每一条都对应一种用户真实遇到的故障
 * （代理抖动、限流、中转站 502、密钥过期、模型名写错），
 * 判错就会让用户对着"aborted"三个字发呆。
 */
export declare function classifyFailure(input: {
    message?: string;
    stopReason?: string;
    timedOut?: boolean;
}): FailureVerdict;
/** 退避时长：base × 2^(n-1)，上限 30 秒。n 从 1 开始。 */
export declare function backoffMs(attempt: number, base: number): number;
/** 一个可尝试的模型路由。 */
export interface RoleCandidate {
    provider: string;
    model: string;
    /** 给人看的标签，例如 `provider-id/model-id`。 */
    label: string;
}
/**
 * 一个角色只有一个路由：写了什么就用什么，留空就继承父 agent。
 *
 * 这里**故意没有候选链**。角色级备用模型（fallbacks）、以及「配置的模型跑不通就
 * 偷偷改用父 agent 的路由重试」两条退路都被删掉了：它们只会产出「看起来开完了会、
 * 其实是同一个模型在自问自答」的纪要——比开不起来更浪费父 agent 的 token。
 * 跑不通就当场停下，把原因和修法交给用户。
 */
export declare function candidateFor(role: any): RoleCandidate;
/**
 * 一次发言的缓存键。
 *
 * 五个维度缺一不可：换阶段、换轮次、换角色、换模型路由、改提示词，
 * 都必须产生不同的键——否则会把上一场的结论当成这一场的，那是比"重跑"坏得多的错误。
 * prompt 参与哈希，所以前序输出只要有一个字不同，后续自然全部落空（这正是我们要的）。
 */
export declare function cacheKey(input: {
    stage: string;
    round: number;
    roleId: string;
    route: string;
    prompt: string;
}): string;
/** 模型路由指纹：同一 role 换了 provider/model/preset/persona/maxTokens 都必须换键。 */
export declare function routeFor(role: any, candidate: RoleCandidate): string;
/** 从旧 record 还原出重新开一场会议所需的参数（续跑用）。 */
export declare function resumeArgsFrom(record: any): {
    topic: string;
    materials: string;
    maxRounds?: number;
    peers?: string[];
};
/**
 * 读取角色配置。优先级（设计文档 11.2 / M5）：
 *   1) ctx.settings 里的 `zuhui` 命名空间（由设置卡片写入）——最高优先；
 *   2) 同目录 zuhui-roles.json（文件式，可选）——仅当 settings 不可用/为空时；
 *   3) 内置默认角色（provider/model 为空 = 不覆盖）。
 * 任何来源都允许缺字段，缺了就回退到内置默认。
 */
/**
 * Unwrap the runtime reference schemastery puts around every `.volatile()` leaf.
 *
 * This is the difference between "the settings show 40000" and "the meeting runs
 * with 40000". A field marked `.volatile()` — which the desktop settings form
 * requires to make a field editable — parses to an opaque wrapper carrying the
 * value behind `get()`, **even when the row config supplies one**:
 *
 *     Config({ roles: { chair: { maxTokens: 40000 } } }).roles.chair.maxTokens
 *     // => object {}   with .get() === 40000
 *
 * So reading `fiber.config` as plain data silently yields nothing: every string
 * field fails `typeof === 'string'` and every number fails
 * `Number.isSafeInteger`, and the plugin falls back to its built-in defaults
 * while the form shows the configured values. `@deepseek-ai/dsh-settings` reads
 * the same config through its own `plainConfig()` for exactly this reason.
 *
 * Pure and exported so the rule is verifiable against a real parse.
 */
export declare function unwrapVolatile(value: any): any;
export declare function loadConfig(ctx: any): Promise<Config>;
/**
 * 内置角色模板：chair / 方案导师（producer）/ 评审导师（reviewer）。
 *
 * 这是「预设」的唯一真源：运行期回退（{@link builtinRoles}）用它，设置表单的
 * schema 默认值也用它——表单要能**看见**预设，靠的就是 schema 里这几项默认值，
 * 否则字段空白，用户会以为预设被删了。provider/model 留空（=不覆盖）。
 * 大师兄角色已移除——结构化总结由 chair 承担。
 */
export declare const ROLE_TEMPLATES: readonly {
    id: 'chair' | 'mentorA' | 'mentorB';
    kind: 'chair' | 'peer';
    roleKind: 'producer' | 'reviewer';
    name: string;
    /** 默认不指定 agent preset（空字符串 = 继承父 agent；插件不再随包注册 preset）。 */
    preset: string;
    persona: Record<PersonaStyle, string>;
}[];
/**
 * 把输入的任意风格值规整成合法的 {@link PersonaStyle}：未知/空值一律回退到
 * `neutral`（不抛错、不拒收），保证旧配置（没有 personaStyle）照常工作。
 */
export declare function unifyPersonaStyle(value: unknown): PersonaStyle;
/** 内置预设人设：按角色 id + 风格取文本，缺省回退到 `neutral`。 */
export declare function personaFor(id: 'chair' | 'mentorA' | 'mentorB', style: PersonaStyle): string;
/**
 * 判断一段用户人设文本是否与「某个风格下的该角色预设人设」完全一致。
 * 本插件只覆盖 chair/mentorA/mentorB 三套风格预设（extra 无风格预设，
 * 永远按用户文本处理）。
 */
export declare function isPresetPersona(id: string, text: string): boolean;
/** The route and per-turn output budget one role actually runs with. */
export interface EffectiveRole {
    id: string;
    provider: string;
    model: string;
    /** `0` means "no explicit limit" — the model/provider default applies. */
    maxTokens: number;
    reasoningEffort: string;
}
/**
 * Capture what each role will ACTUALLY run with, at meeting start.
 *
 * This exists because a `max-tokens` failure is otherwise impossible to tell
 * apart from "my setting never reached the run". The plugin reads its row config
 * when it mounts, so a value changed afterwards (settings form or profile patch)
 * silently keeps the old number until the row remounts — and the meeting record
 * used to show only role ids, leaving nothing to compare against.
 *
 * Pure, so the projection is verifiable offline.
 */
export declare function describeEffectiveRoles(roles: readonly any[]): EffectiveRole[];
/** One line of the runtime-configuration section in the minutes. */
export declare function formatEffectiveRole(role: EffectiveRole): string;
/**
 * Explain a child run's stop reason in the terms that make it actionable.
 *
 * Both interesting reasons name a symptom rather than a cause: `max-tokens` does
 * not say whether the budget went to thinking or to a truncated answer, and
 * `aborted` does not say that it was this meeting's own deadline. The numbers
 * that disambiguate them — the limit in force, the wall clock burned, how much
 * actually came back — are all available here, so the message carries them.
 *
 * Pure, so the wording is verifiable offline.
 */
export declare function describeStopReason(stopReason: string, facts: {
    provider?: string;
    model?: string;
    maxTokens?: number;
    ms?: number;
    producedChars?: number;
    deadlineMs?: number;
    /** Wall clock already spent by the whole meeting when this call was cut. */
    meetingElapsedMs?: number;
    diagnostic?: string;
}): string;
/** Wall clock the meeting has already spent, for deadline-relative reporting. */
export declare function meetingElapsed(record: any): number;
/**
 * 一个角色彻底失败后的唯一处理：**整场立即中止**。
 *
 * 这里刻意不做任何退让——不换备用模型、不套用父 agent 的路由、也不让会议带着
 * 空洞继续跑下去。一场「看起来开完了、其实是同一个模型在自问自答」的假会议比
 * 开不起来更贵：它烧掉父 agent 的 token，还要用户逐条核对谁在说话。
 *
 * 中止时把角色、路由、preset、原因、修法一起写进 `record.fatal`，由
 * {@link failureStatusBlock} 原样呈现给用户；同一个失败只记第一次。
 */
export declare function failMeeting(record: any, input: {
    role: Role;
    stageName: string;
    round: number;
    candidate: RoleCandidate;
    verdict: FailureVerdict;
    log: any[];
}): {
    ok: false;
};
/** 按失败类型给出「具体去改哪里」——用户看到的不是「失败了」，而是下一句该做什么。 */
export declare function fatalFixHint(kind: string, agentPreset: string): string;
/**
 * 把某个阶段的 parsed 结果压成"人看的"几条要点，用于纪要。
 *
 * 纯函数、导出以便测试。对缺字段、类型不符、空数组保持宽容（取不到就跳过）。
 */
export declare function summarizeStage(stageName: string, parsed: any): string[];
export declare function renderMarkdown(record: any, result: any, transcriptLimit?: number): string;
/**
 * 把 exec 收缩成会议要长期持有的那一份。
 *
 * 只读字段（cwd）可以抠出来固定；agent 必须**原样保留引用**——宿主派子 agent 时用
 * `agents.get(parent.id) === parent` 校验身份，换成替身会让每次派单都抛
 * "subagent creation requires the exact live parent agent"（0.2.2 起的行为）。
 */
export declare function stableExec(exec: any): any;
/**
 * 把会议记录压成"一行一段"的时间线，供 zuhui_status 增量返回。
 *
 * 纯函数、导出以便测试。它是无状态的：任何时候从 record.stages 重算，
 * 所以插件重载、进程切换都不影响（旧条目照常出现在同一边界上）。
 */
export declare function timelineLines(record: any): string[];
/**
 * 在纪要顶部生成醒目的"状态块"，好让失败立刻被发现。没有失败阶段时返回空串。
 *
 * 致命失败优先：一旦本场被 {@link failMeeting} 中止，标题从"有角色未完成"升级为
 * "本场已中止"，并把路由、preset、原因和修法一次说清——用户不需要再去猜是哪个角色的
 * 哪个配置错了。
 */
/**
 * 从落盘记录推断会议状态（进程重启后 zuhui_status 只剩这条路可走）。
 *
 * 早先返回 'finished' / 'interrupted'：既不在 status 词表里，也丢掉了「有没有结论」
 * 这个唯一要紧的事实——用户看到的只是「结束了」。判据与 runMeeting 一致：没有
 * 主持的 VERDICT 就是 degraded，有 VERDICT 才按收敛与否分 consensus / disagreement。
 */
export declare function recordStatus(record: any): string;
export declare function failureStatusBlock(record: any): string;
export declare function apply(ctx: any, applyConfig?: any): void;
export {};
