/**
 * The `/zuhui` skill — the discoverable entry point for zuhui mode.
 *
 * Typing `/` in the composer lists every user-invocable skill the host serves
 * (`skills/list`, rendered by `@deepseek-ai/dsh-client-ui-skill`), and sending
 * `/zuhui <议题>` makes the host's pre-step boundary inline this skill's body as
 * instructions for that step. That is what turns "type /zuhui" into entering the
 * meeting deterministically: the model does not have to decide to look for the
 * tool, it is told to call it.
 *
 * The skill is registered in memory through the skill registry
 * (`@deepseek-ai/dsh-skill`'s `ctx.skills.register`), which is the documented
 * path for a plugin that ships its own skill data — no file has to be dropped
 * into a scanned root. The registry validates the definition when it loads it,
 * so every required field (`name`, `description`, `source`, `content`) has to be
 * present; `verify-skill.mjs` mounts the real registry and round-trips this
 * definition to prove it loads.
 */
import type { Context } from '@deepseek-ai/cordis'

/** The registry's name rule is `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`. */
export const SKILL_NAME = 'zuhui'

/** One line for the `/` menu and the model-facing catalog. */
export const SKILL_DESCRIPTION =
  '组会模式：多个模型就同一议题各自独立作答、互相评审、逐条修订，收敛到共识或把分歧交回你裁决。'

/** When to reach for it; shown alongside the description. */
export const SKILL_WHEN_TO_USE =
  '当你想让多个模型交叉评审一个议题时（实验设计、论文论证、代码方案、结论可信度），或在输入框里输入 /zuhui。'

/**
 * The body the host inlines as instructions for the step.
 *
 * Written as orders rather than description: it runs after the user's message,
 * so it is the last thing the model reads before answering, and its whole job is
 * to route the request into the `zuhui` tool without the model answering itself.
 */
export const SKILL_CONTENT = `用户这条消息以 \`/zuhui\` 开头，这是「组会模式」的入口。先检查是否提供了议题。

1. 如果 \`/zuhui\` 后面没有实质内容（空的、只有空白、或只有标点），先问用户这次要讨论什么，然后停止。不要调用工具，也不要自行沿用之前的议题。
2. 取 \`/zuhui\` 之后的**全部原文**作为议题：原样保留，不要改写、概括、翻译或补全。用户没提额外要求就不要自行添加。
3. 立刻调用 \`zuhui\` 工具，\`topic\` 传这段文字。若同一段里还带了待评审的材料（数据说明、代码、论文段落、实验记录），一并放进 \`materials\`。
4. **不要自己先回答这个议题**，也不要先给方案或结论。这场讨论由 \`zuhui\` 工具组织：多个模型各自独立作答、互相评审、逐条回应并修订，最后由会议主持收敛或把分歧交回用户裁决。
5. \`zuhui\` 工具返回后，把它的结果**如实**转达：达成共识就说共识及其依据；存在分歧就列出分歧点、各方理由和需要用户裁决的问题；出现失败或降级就照实说明。**绝不把「存在分歧」叙述成「已达成共识」**，也不要替模型补写它们没说过的结论。
6. \`zuhui\` 返回的 \`recordPath\`（完整落盘纪要）与实时记录文件（同目录下 \`<meetingId>.live.md\`）仅在路径存在时报告，方便回溯原始逐轮记录。若某个角色跑不起来，会议会**整场中止**，纪要顶部会写一段「🛑 本场已中止」（角色、阶段轮次、使用路由、使用 preset、原因类型、原因、怎么修）——把这段如实转达给用户，尤其「怎么修」那一行：那是用户只需改**一处配置**就能重跑的依据。插件不会自动换模型，也不会改用父 agent 的路由兜底，所以不存在「某一段被悄悄换成另一个模型」的情况，不要编造这种可能。唯一的自动动作是瞬时故障（超时/网络/429/5xx）按 \`maxRetries\` 退避重试，重试用尽同样中止。如果这次没跑完，告知用户 meetingId。用户要求继续时再调用 zuhui_resume（参数 meetingId），缓存匹配的已完成阶段可以复用；续跑会覆盖原记录。

   如果这次用 wait:false 启动（用户明确说"先启动、别等"时你才这样做），先回复一句「会议已在后台启动」并给出 meetingId；用户再问进度时调用 zuhui_status。默认应当 wait:true，直接等结果。

可选参数——用户明确提到才传，否则不要传：\`peers\` 指定只用哪些评审角色；\`maxRounds\` 覆盖交叉评审轮数上限（1–4）。`

/**
 * The registry's runtime-skill definition.
 *
 * `provider` is left out on purpose: the registry stamps runtime registrations
 * with its reserved `runtime` provider name.
 */
export const ZUHUI_SKILL = {
  name: SKILL_NAME,
  description: SKILL_DESCRIPTION,
  whenToUse: SKILL_WHEN_TO_USE,
  content: SKILL_CONTENT,
  /** Provenance for the registry's definition validation. */
  source: 'zuhui-plugin',
  /** Both surfaces: the `/` menu lists it, and the model may reach for it too. */
  invocation: { modelInvocable: true, userInvocable: true },
} as const

/** The slice of the skill registry this plugin uses. */
interface SkillsService {
  register: (skill: Record<string, unknown>) => () => void
  /** Used only for the post-registration read-back diagnostic. */
  list?: (options?: { cwd?: string }) => Promise<{ name: string }[]>
}

/** Resolve the registry without declaring it as a hard dependency. */
function skillsOf(ctx: Context): SkillsService | undefined {
  if (typeof ctx.get !== 'function') return undefined
  try {
    const skills = ctx.get<SkillsService>('skills')
    if (skills !== undefined && typeof skills.register === 'function') return skills
  } catch {
    /* an absent or inactive registry is not an error for this optional feature */
  }
  return undefined
}

/**
 * Register the `/zuhui` skill so it appears in the composer's `/` menu.
 *
 * The registry is optional. Registration is attempted right away — the registry
 * is normally already active by the time a profile bundle applies — and when it
 * is not, the work moves onto a `ctx.inject(['skills'], …)` child fiber instead
 * of being dropped: that waits for the service without making it a hard
 * dependency, so a deployment that mounts no skill service still loads this
 * plugin and keeps its `zuhui` tool.
 *
 * @param ctx - the host plugin context.
 * @param report - optional diagnostics sink (the host half traces to a file).
 * @returns whether the registration happened on this context immediately.
 */
export function registerZuhuiSkill(ctx: Context, report?: (line: string) => void): boolean {
  const registerOn = (host: Context): boolean => {
    const skills = skillsOf(host)
    if (skills === undefined) return false
    try {
      host.effect(() => skills.register({ ...ZUHUI_SKILL }), 'zuhui: /zuhui skill')
    } catch {
      report?.('zuhui: /zuhui skill effect failed')
      return false
    }
    report?.('zuhui: /zuhui skill registered')
    // Decisive diagnostic. A registration that lands in a layer the session does
    // not read produces no menu entry, and only a read-back from the same
    // registry distinguishes that from "never registered at all".
    if (report && typeof skills.list === 'function') {
      void Promise.resolve()
        .then(() => skills.list?.({ cwd: process.cwd() }))
        .then((rows) =>
          report?.(`zuhui: skills.list contains zuhui = ${(rows ?? []).some(row => row.name === 'zuhui')}`),
        )
        .catch(() =>
          report?.('zuhui: skills.list readback failed'),
        )
    }
    return true
  }

  if (registerOn(ctx)) return true
  try {
    ctx.inject(['skills'], (child: Context) => {
      report?.('zuhui: skills service appeared; registering /zuhui skill')
      registerOn(child)
    })
  } catch {
    report?.('zuhui: skills inject gate failed')
  }
  return false
}
