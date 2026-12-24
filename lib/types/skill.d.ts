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
import type { Context } from '@deepseek-ai/cordis';
/** The registry's name rule is `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`. */
export declare const SKILL_NAME = "zuhui";
/** One line for the `/` menu and the model-facing catalog. */
export declare const SKILL_DESCRIPTION = "\u7EC4\u4F1A\u6A21\u5F0F\uFF1A\u591A\u4E2A\u6A21\u578B\u5C31\u540C\u4E00\u8BAE\u9898\u5404\u81EA\u72EC\u7ACB\u4F5C\u7B54\u3001\u4E92\u76F8\u8BC4\u5BA1\u3001\u9010\u6761\u4FEE\u8BA2\uFF0C\u6536\u655B\u5230\u5171\u8BC6\u6216\u628A\u5206\u6B67\u4EA4\u56DE\u4F60\u88C1\u51B3\u3002";
/** When to reach for it; shown alongside the description. */
export declare const SKILL_WHEN_TO_USE = "\u5F53\u4F60\u60F3\u8BA9\u591A\u4E2A\u6A21\u578B\u4EA4\u53C9\u8BC4\u5BA1\u4E00\u4E2A\u8BAE\u9898\u65F6\uFF08\u5B9E\u9A8C\u8BBE\u8BA1\u3001\u8BBA\u6587\u8BBA\u8BC1\u3001\u4EE3\u7801\u65B9\u6848\u3001\u7ED3\u8BBA\u53EF\u4FE1\u5EA6\uFF09\uFF0C\u6216\u5728\u8F93\u5165\u6846\u91CC\u8F93\u5165 /zuhui\u3002";
/**
 * The body the host inlines as instructions for the step.
 *
 * Written as orders rather than description: it runs after the user's message,
 * so it is the last thing the model reads before answering, and its whole job is
 * to route the request into the `zuhui` tool without the model answering itself.
 */
export declare const SKILL_CONTENT = "\u7528\u6237\u8FD9\u6761\u6D88\u606F\u4EE5 `/zuhui` \u5F00\u5934\uFF0C\u8FD9\u662F\u300C\u7EC4\u4F1A\u6A21\u5F0F\u300D\u7684\u5165\u53E3\u3002\u5148\u68C0\u67E5\u662F\u5426\u63D0\u4F9B\u4E86\u8BAE\u9898\u3002\n\n1. \u5982\u679C `/zuhui` \u540E\u9762\u6CA1\u6709\u5B9E\u8D28\u5185\u5BB9\uFF08\u7A7A\u7684\u3001\u53EA\u6709\u7A7A\u767D\u3001\u6216\u53EA\u6709\u6807\u70B9\uFF09\uFF0C\u5148\u95EE\u7528\u6237\u8FD9\u6B21\u8981\u8BA8\u8BBA\u4EC0\u4E48\uFF0C\u7136\u540E\u505C\u6B62\u3002\u4E0D\u8981\u8C03\u7528\u5DE5\u5177\uFF0C\u4E5F\u4E0D\u8981\u81EA\u884C\u6CBF\u7528\u4E4B\u524D\u7684\u8BAE\u9898\u3002\n2. \u53D6 `/zuhui` \u4E4B\u540E\u7684**\u5168\u90E8\u539F\u6587**\u4F5C\u4E3A\u8BAE\u9898\uFF1A\u539F\u6837\u4FDD\u7559\uFF0C\u4E0D\u8981\u6539\u5199\u3001\u6982\u62EC\u3001\u7FFB\u8BD1\u6216\u8865\u5168\u3002\u7528\u6237\u6CA1\u63D0\u989D\u5916\u8981\u6C42\u5C31\u4E0D\u8981\u81EA\u884C\u6DFB\u52A0\u3002\n3. \u7ACB\u523B\u8C03\u7528 `zuhui` \u5DE5\u5177\uFF0C`topic` \u4F20\u8FD9\u6BB5\u6587\u5B57\u3002\u82E5\u540C\u4E00\u6BB5\u91CC\u8FD8\u5E26\u4E86\u5F85\u8BC4\u5BA1\u7684\u6750\u6599\uFF08\u6570\u636E\u8BF4\u660E\u3001\u4EE3\u7801\u3001\u8BBA\u6587\u6BB5\u843D\u3001\u5B9E\u9A8C\u8BB0\u5F55\uFF09\uFF0C\u4E00\u5E76\u653E\u8FDB `materials`\u3002\n4. **\u4E0D\u8981\u81EA\u5DF1\u5148\u56DE\u7B54\u8FD9\u4E2A\u8BAE\u9898**\uFF0C\u4E5F\u4E0D\u8981\u5148\u7ED9\u65B9\u6848\u6216\u7ED3\u8BBA\u3002\u8FD9\u573A\u8BA8\u8BBA\u7531 `zuhui` \u5DE5\u5177\u7EC4\u7EC7\uFF1A\u591A\u4E2A\u6A21\u578B\u5404\u81EA\u72EC\u7ACB\u4F5C\u7B54\u3001\u4E92\u76F8\u8BC4\u5BA1\u3001\u9010\u6761\u56DE\u5E94\u5E76\u4FEE\u8BA2\uFF0C\u6700\u540E\u7531\u4F1A\u8BAE\u4E3B\u6301\u6536\u655B\u6216\u628A\u5206\u6B67\u4EA4\u56DE\u7528\u6237\u88C1\u51B3\u3002\n5. `zuhui` \u5DE5\u5177\u8FD4\u56DE\u540E\uFF0C\u628A\u5B83\u7684\u7ED3\u679C**\u5982\u5B9E**\u8F6C\u8FBE\uFF1A\u8FBE\u6210\u5171\u8BC6\u5C31\u8BF4\u5171\u8BC6\u53CA\u5176\u4F9D\u636E\uFF1B\u5B58\u5728\u5206\u6B67\u5C31\u5217\u51FA\u5206\u6B67\u70B9\u3001\u5404\u65B9\u7406\u7531\u548C\u9700\u8981\u7528\u6237\u88C1\u51B3\u7684\u95EE\u9898\uFF1B\u51FA\u73B0\u5931\u8D25\u6216\u964D\u7EA7\u5C31\u7167\u5B9E\u8BF4\u660E\u3002**\u7EDD\u4E0D\u628A\u300C\u5B58\u5728\u5206\u6B67\u300D\u53D9\u8FF0\u6210\u300C\u5DF2\u8FBE\u6210\u5171\u8BC6\u300D**\uFF0C\u4E5F\u4E0D\u8981\u66FF\u6A21\u578B\u8865\u5199\u5B83\u4EEC\u6CA1\u8BF4\u8FC7\u7684\u7ED3\u8BBA\u3002\n6. `zuhui` \u8FD4\u56DE\u7684 `recordPath`\uFF08\u5B8C\u6574\u843D\u76D8\u7EAA\u8981\uFF09\u4E0E\u5B9E\u65F6\u8BB0\u5F55\u6587\u4EF6\uFF08\u540C\u76EE\u5F55\u4E0B `<meetingId>.live.md`\uFF09\u4EC5\u5728\u8DEF\u5F84\u5B58\u5728\u65F6\u62A5\u544A\uFF0C\u65B9\u4FBF\u56DE\u6EAF\u539F\u59CB\u9010\u8F6E\u8BB0\u5F55\u3002\u82E5\u67D0\u4E2A\u89D2\u8272\u8DD1\u4E0D\u8D77\u6765\uFF0C\u4F1A\u8BAE\u4F1A**\u6574\u573A\u4E2D\u6B62**\uFF0C\u7EAA\u8981\u9876\u90E8\u4F1A\u5199\u4E00\u6BB5\u300C\uD83D\uDED1 \u672C\u573A\u5DF2\u4E2D\u6B62\u300D\uFF08\u89D2\u8272\u3001\u9636\u6BB5\u8F6E\u6B21\u3001\u4F7F\u7528\u8DEF\u7531\u3001\u4F7F\u7528 preset\u3001\u539F\u56E0\u7C7B\u578B\u3001\u539F\u56E0\u3001\u600E\u4E48\u4FEE\uFF09\u2014\u2014\u628A\u8FD9\u6BB5\u5982\u5B9E\u8F6C\u8FBE\u7ED9\u7528\u6237\uFF0C\u5C24\u5176\u300C\u600E\u4E48\u4FEE\u300D\u90A3\u4E00\u884C\uFF1A\u90A3\u662F\u7528\u6237\u53EA\u9700\u6539**\u4E00\u5904\u914D\u7F6E**\u5C31\u80FD\u91CD\u8DD1\u7684\u4F9D\u636E\u3002\u63D2\u4EF6\u4E0D\u4F1A\u81EA\u52A8\u6362\u6A21\u578B\uFF0C\u4E5F\u4E0D\u4F1A\u6539\u7528\u7236 agent \u7684\u8DEF\u7531\u515C\u5E95\uFF0C\u6240\u4EE5\u4E0D\u5B58\u5728\u300C\u67D0\u4E00\u6BB5\u88AB\u6084\u6084\u6362\u6210\u53E6\u4E00\u4E2A\u6A21\u578B\u300D\u7684\u60C5\u51B5\uFF0C\u4E0D\u8981\u7F16\u9020\u8FD9\u79CD\u53EF\u80FD\u3002\u552F\u4E00\u7684\u81EA\u52A8\u52A8\u4F5C\u662F\u77AC\u65F6\u6545\u969C\uFF08\u8D85\u65F6/\u7F51\u7EDC/429/5xx\uFF09\u6309 `maxRetries` \u9000\u907F\u91CD\u8BD5\uFF0C\u91CD\u8BD5\u7528\u5C3D\u540C\u6837\u4E2D\u6B62\u3002\u5982\u679C\u8FD9\u6B21\u6CA1\u8DD1\u5B8C\uFF0C\u544A\u77E5\u7528\u6237 meetingId\u3002\u7528\u6237\u8981\u6C42\u7EE7\u7EED\u65F6\u518D\u8C03\u7528 zuhui_resume\uFF08\u53C2\u6570 meetingId\uFF09\uFF0C\u7F13\u5B58\u5339\u914D\u7684\u5DF2\u5B8C\u6210\u9636\u6BB5\u53EF\u4EE5\u590D\u7528\uFF1B\u7EED\u8DD1\u4F1A\u8986\u76D6\u539F\u8BB0\u5F55\u3002\n\n   \u5982\u679C\u8FD9\u6B21\u7528 wait:false \u542F\u52A8\uFF08\u7528\u6237\u660E\u786E\u8BF4\"\u5148\u542F\u52A8\u3001\u522B\u7B49\"\u65F6\u4F60\u624D\u8FD9\u6837\u505A\uFF09\uFF0C\u5148\u56DE\u590D\u4E00\u53E5\u300C\u4F1A\u8BAE\u5DF2\u5728\u540E\u53F0\u542F\u52A8\u300D\u5E76\u7ED9\u51FA meetingId\uFF1B\u7528\u6237\u518D\u95EE\u8FDB\u5EA6\u65F6\u8C03\u7528 zuhui_status\u3002\u9ED8\u8BA4\u5E94\u5F53 wait:true\uFF0C\u76F4\u63A5\u7B49\u7ED3\u679C\u3002\n\n\u53EF\u9009\u53C2\u6570\u2014\u2014\u7528\u6237\u660E\u786E\u63D0\u5230\u624D\u4F20\uFF0C\u5426\u5219\u4E0D\u8981\u4F20\uFF1A`peers` \u6307\u5B9A\u53EA\u7528\u54EA\u4E9B\u8BC4\u5BA1\u89D2\u8272\uFF1B`maxRounds` \u8986\u76D6\u4EA4\u53C9\u8BC4\u5BA1\u8F6E\u6570\u4E0A\u9650\uFF081\u20134\uFF09\u3002";
/**
 * The registry's runtime-skill definition.
 *
 * `provider` is left out on purpose: the registry stamps runtime registrations
 * with its reserved `runtime` provider name.
 */
export declare const ZUHUI_SKILL: {
    readonly name: "zuhui";
    readonly description: "组会模式：多个模型就同一议题各自独立作答、互相评审、逐条修订，收敛到共识或把分歧交回你裁决。";
    readonly whenToUse: "当你想让多个模型交叉评审一个议题时（实验设计、论文论证、代码方案、结论可信度），或在输入框里输入 /zuhui。";
    readonly content: "用户这条消息以 `/zuhui` 开头，这是「组会模式」的入口。先检查是否提供了议题。\n\n1. 如果 `/zuhui` 后面没有实质内容（空的、只有空白、或只有标点），先问用户这次要讨论什么，然后停止。不要调用工具，也不要自行沿用之前的议题。\n2. 取 `/zuhui` 之后的**全部原文**作为议题：原样保留，不要改写、概括、翻译或补全。用户没提额外要求就不要自行添加。\n3. 立刻调用 `zuhui` 工具，`topic` 传这段文字。若同一段里还带了待评审的材料（数据说明、代码、论文段落、实验记录），一并放进 `materials`。\n4. **不要自己先回答这个议题**，也不要先给方案或结论。这场讨论由 `zuhui` 工具组织：多个模型各自独立作答、互相评审、逐条回应并修订，最后由会议主持收敛或把分歧交回用户裁决。\n5. `zuhui` 工具返回后，把它的结果**如实**转达：达成共识就说共识及其依据；存在分歧就列出分歧点、各方理由和需要用户裁决的问题；出现失败或降级就照实说明。**绝不把「存在分歧」叙述成「已达成共识」**，也不要替模型补写它们没说过的结论。\n6. `zuhui` 返回的 `recordPath`（完整落盘纪要）与实时记录文件（同目录下 `<meetingId>.live.md`）仅在路径存在时报告，方便回溯原始逐轮记录。若某个角色跑不起来，会议会**整场中止**，纪要顶部会写一段「🛑 本场已中止」（角色、阶段轮次、使用路由、使用 preset、原因类型、原因、怎么修）——把这段如实转达给用户，尤其「怎么修」那一行：那是用户只需改**一处配置**就能重跑的依据。插件不会自动换模型，也不会改用父 agent 的路由兜底，所以不存在「某一段被悄悄换成另一个模型」的情况，不要编造这种可能。唯一的自动动作是瞬时故障（超时/网络/429/5xx）按 `maxRetries` 退避重试，重试用尽同样中止。如果这次没跑完，告知用户 meetingId。用户要求继续时再调用 zuhui_resume（参数 meetingId），缓存匹配的已完成阶段可以复用；续跑会覆盖原记录。\n\n   如果这次用 wait:false 启动（用户明确说\"先启动、别等\"时你才这样做），先回复一句「会议已在后台启动」并给出 meetingId；用户再问进度时调用 zuhui_status。默认应当 wait:true，直接等结果。\n\n可选参数——用户明确提到才传，否则不要传：`peers` 指定只用哪些评审角色；`maxRounds` 覆盖交叉评审轮数上限（1–4）。";
    /** Provenance for the registry's definition validation. */
    readonly source: "zuhui-plugin";
    /** Both surfaces: the `/` menu lists it, and the model may reach for it too. */
    readonly invocation: {
        readonly modelInvocable: true;
        readonly userInvocable: true;
    };
};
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
export declare function registerZuhuiSkill(ctx: Context, report?: (line: string) => void): boolean;
