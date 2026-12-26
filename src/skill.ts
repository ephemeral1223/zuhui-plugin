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
  '组会模式：多个模型就同一议题各自独立作答、互相评审、逐条修订，说明结论与关键取舍。'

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

1. 如果 \`/zuhui\` 后面没有实质内容（空的、只有空白、只有模式名或只有标点），先问用户这次要讨论什么，然后停止。不要调用工具，也不要自行沿用之前的议题。
2. 取 \`/zuhui\` 之后的**议题原文**作为议题：原样保留，不要改写、概括、翻译或补全。用户没提额外要求就不要自行添加。
3. 立刻调用 \`zuhui\` 工具，\`topic\` 传这段文字。若同一段里还带了待评审的材料（数据说明、代码、论文段落、实验记录），与议题分开，附件只填一次，放进 \`materials\`。
4. **不要自己先回答这个议题**，也不要先给方案或结论。这场讨论由 \`zuhui\` 工具组织：多个模型各自独立作答、互相评审、逐条回应并修订，最后由会议主持写出完整答复。
5. 工具完成后，直接用自然、流畅、像真人导师面对面讲透思路一样的中文回答用户，沿用主持答复的论证逻辑与语气。不同段落按内在逻辑关系划分，多用因果、转折、递进等逻辑连接词，把原理自然揉进每一步做法里。**严禁**写成「核心判断：」「推荐路线：」「所用原理：」「规模与工期：」「红线：」这种加粗标签加冒号的填表式报告提纲，也不要在一句话里用多个分号和多层括号堆砌参数；不要在各段里反复穿插“不能承诺……”“未实测确认……”之类的防御性免责声明，只用结尾一小段平实交代最容易踩的坑即可。如果用户要求生成方案文档存入项目文件夹，**写入的文档应充分保留组会沉淀的全部关键原理、步骤与参数细节（不要二次缩水），采用流畅的逻辑论述并按需配合清晰紧凑的 Markdown 对比表**；写完后，对话框里用 2–3 段连贯自然的导读讲清核心思路与关键留意点并附文件路径即可。不要用「组会结果说明」开头，不逐栏搬运纪要、状态码、角色和编号；若随后会话中出现其他插件自动插入的 \`[Thread digest]\` 等子任务状态摘要，无需重复回应或二次展开。用户主动要过程或纪要时再展开。
   如实保留真实分歧及其理由，用「如果……就……」说明选择对结果的影响。尚未复核只说明修改还没被检查，不代表有人反对，不要求用户裁决。只追问会改变下一步的重要问题。必要的安全提醒要具体，不重复免责。不要把未经验证的说法写成共识，不替角色编造结论。
6. 失败或降级必须如实说明。若某个角色跑不起来，会议会**整场中止**，纪要顶部会写一段「🛑 本场已中止」（角色、阶段轮次、使用路由、使用 preset、原因类型、原因、怎么修）——把这段如实转达给用户，尤其「怎么修」那一行：那是用户只需改**一处配置**就能重跑的依据。插件不会自动换模型，也不会改用父 agent 的路由兜底，所以不存在「某一段被悄悄换成另一个模型」的情况，不要编造这种可能。同一阶段内网络/429/5xx 等瞬时故障按 \`maxRetries\` 退避重试，阶段超时不能重置。如果这次没跑完，告知用户 meetingId。用户要求继续时再调用 zuhui_resume（参数 meetingId），缓存匹配的已完成阶段可以复用；续跑会覆盖原记录。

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
export const ENTRIES = [
  ['zuhui', '', '默认模式'],
  ['zuhui-ex', 'explore', '发散，发展想法'],
  ['zuhui-st', 'regular', '常规，解决问题'],
  ['zuhui-au', 'audit', '验收，核查原件'],
] as const

export const SKILLS = ENTRIES.map(([name, mode, purpose]) => ({
  ...ZUHUI_SKILL,
  name,
  description: purpose + ' · ' + SKILL_DESCRIPTION,
  whenToUse: SKILL_WHEN_TO_USE.replace('/zuhui', '/' + name),
  content:
    SKILL_CONTENT.replaceAll('/zuhui', '/' + name) +
    '\n完整命令与议题以空白分隔。' +
    (mode ? '必须传 mode=' + mode : '默认省略 mode，保留题目中的中文前缀。不要根据题意猜测模式，只有用户紧接命令写明 mode=regular、mode=explore 或 mode=audit 才传对应参数。') +
    ' 专用命令优先于显式 mode、页面默认和常规。材料不足仍开会，说明影响结论的缺口。' +
    '\n示例 /zuhui 如何选样？  /zuhui-ex 发展想法  /zuhui-st 分析原因  /zuhui-au 核查原始结论',
}))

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
      for (const skill of SKILLS) host.effect(() => skills.register(skill), 'zuhui: /' + skill.name + ' skill')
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
          report?.(`zuhui: skills.list contains zuhui = ${(rows ?? []).some((row) => row.name === 'zuhui')}`),
        )
        .catch(() => report?.('zuhui: skills.list readback failed'))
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
