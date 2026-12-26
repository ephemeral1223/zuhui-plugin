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
export declare const SKILL_DESCRIPTION = "\u7EC4\u4F1A\u6A21\u5F0F\uFF1A\u591A\u4E2A\u6A21\u578B\u5C31\u540C\u4E00\u8BAE\u9898\u5404\u81EA\u72EC\u7ACB\u4F5C\u7B54\u3001\u4E92\u76F8\u8BC4\u5BA1\u3001\u9010\u6761\u4FEE\u8BA2\uFF0C\u8BF4\u660E\u7ED3\u8BBA\u4E0E\u5173\u952E\u53D6\u820D\u3002";
/** When to reach for it; shown alongside the description. */
export declare const SKILL_WHEN_TO_USE = "\u5F53\u4F60\u60F3\u8BA9\u591A\u4E2A\u6A21\u578B\u4EA4\u53C9\u8BC4\u5BA1\u4E00\u4E2A\u8BAE\u9898\u65F6\uFF08\u5B9E\u9A8C\u8BBE\u8BA1\u3001\u8BBA\u6587\u8BBA\u8BC1\u3001\u4EE3\u7801\u65B9\u6848\u3001\u7ED3\u8BBA\u53EF\u4FE1\u5EA6\uFF09\uFF0C\u6216\u5728\u8F93\u5165\u6846\u91CC\u8F93\u5165 /zuhui\u3002";
/**
 * The body the host inlines as instructions for the step.
 *
 * Written as orders rather than description: it runs after the user's message,
 * so it is the last thing the model reads before answering, and its whole job is
 * to route the request into the `zuhui` tool without the model answering itself.
 */
export declare const SKILL_CONTENT = "\u7528\u6237\u8FD9\u6761\u6D88\u606F\u4EE5 `/zuhui` \u5F00\u5934\uFF0C\u8FD9\u662F\u300C\u7EC4\u4F1A\u6A21\u5F0F\u300D\u7684\u5165\u53E3\u3002\u5148\u68C0\u67E5\u662F\u5426\u63D0\u4F9B\u4E86\u8BAE\u9898\u3002\n\n1. \u5982\u679C `/zuhui` \u540E\u9762\u6CA1\u6709\u5B9E\u8D28\u5185\u5BB9\uFF08\u7A7A\u7684\u3001\u53EA\u6709\u7A7A\u767D\u3001\u53EA\u6709\u6A21\u5F0F\u540D\u6216\u53EA\u6709\u6807\u70B9\uFF09\uFF0C\u5148\u95EE\u7528\u6237\u8FD9\u6B21\u8981\u8BA8\u8BBA\u4EC0\u4E48\uFF0C\u7136\u540E\u505C\u6B62\u3002\u4E0D\u8981\u8C03\u7528\u5DE5\u5177\uFF0C\u4E5F\u4E0D\u8981\u81EA\u884C\u6CBF\u7528\u4E4B\u524D\u7684\u8BAE\u9898\u3002\n2. \u53D6 `/zuhui` \u4E4B\u540E\u7684**\u8BAE\u9898\u539F\u6587**\u4F5C\u4E3A\u8BAE\u9898\uFF1A\u539F\u6837\u4FDD\u7559\uFF0C\u4E0D\u8981\u6539\u5199\u3001\u6982\u62EC\u3001\u7FFB\u8BD1\u6216\u8865\u5168\u3002\u7528\u6237\u6CA1\u63D0\u989D\u5916\u8981\u6C42\u5C31\u4E0D\u8981\u81EA\u884C\u6DFB\u52A0\u3002\n3. \u7ACB\u523B\u8C03\u7528 `zuhui` \u5DE5\u5177\uFF0C`topic` \u4F20\u8FD9\u6BB5\u6587\u5B57\u3002\u82E5\u540C\u4E00\u6BB5\u91CC\u8FD8\u5E26\u4E86\u5F85\u8BC4\u5BA1\u7684\u6750\u6599\uFF08\u6570\u636E\u8BF4\u660E\u3001\u4EE3\u7801\u3001\u8BBA\u6587\u6BB5\u843D\u3001\u5B9E\u9A8C\u8BB0\u5F55\uFF09\uFF0C\u4E0E\u8BAE\u9898\u5206\u5F00\uFF0C\u9644\u4EF6\u53EA\u586B\u4E00\u6B21\uFF0C\u653E\u8FDB `materials`\u3002\n4. **\u4E0D\u8981\u81EA\u5DF1\u5148\u56DE\u7B54\u8FD9\u4E2A\u8BAE\u9898**\uFF0C\u4E5F\u4E0D\u8981\u5148\u7ED9\u65B9\u6848\u6216\u7ED3\u8BBA\u3002\u8FD9\u573A\u8BA8\u8BBA\u7531 `zuhui` \u5DE5\u5177\u7EC4\u7EC7\uFF1A\u591A\u4E2A\u6A21\u578B\u5404\u81EA\u72EC\u7ACB\u4F5C\u7B54\u3001\u4E92\u76F8\u8BC4\u5BA1\u3001\u9010\u6761\u56DE\u5E94\u5E76\u4FEE\u8BA2\uFF0C\u6700\u540E\u7531\u4F1A\u8BAE\u4E3B\u6301\u5199\u51FA\u5B8C\u6574\u7B54\u590D\u3002\n5. \u5DE5\u5177\u5B8C\u6210\u540E\uFF0C\u76F4\u63A5\u7528\u81EA\u7136\u4E2D\u6587\u56DE\u7B54\u7528\u6237\uFF0C\u6CBF\u7528\u4E3B\u6301\u7B54\u590D\u7684\u903B\u8F91\u4E0E\u8BED\u6C14\u3002\u5148\u7ED9\u80FD\u76F4\u63A5\u6267\u884C\u7684\u7ED3\u8BBA\u4E0E\u8DEF\u7EBF\uFF0C\u518D\u987A\u7740\u56E0\u679C\u3001\u8F6C\u6298\u3001\u9012\u8FDB\u7B49\u903B\u8F91\u5173\u7CFB\u5212\u5206\u6BB5\u843D\uFF0C\u4FDD\u6301\u6E05\u6670\u7684\u884C\u6587\u5C42\u6B21\u3002\u6B63\u9762\u8BB2\u6E05\u600E\u4E48\u5E72\uFF0C\u628A\u524D\u63D0\u9650\u5236\u4E0E\u89E6\u53D1\u505C\u5DE5\u6216\u6539\u5411\u7684\u7EA2\u7EBF\u96C6\u4E2D\u6536\u62E2\u5728\u7ED3\u5C3E\u4E00\u5904\u8BF4\u6E05\uFF0C\u4E0D\u8981\u5728\u6BCF\u6BB5\u91CC\u53CD\u590D\u7A7F\u63D2\u9632\u5FA1\u6027\u514D\u8D23\u58F0\u660E\u3002\u5982\u679C\u672C\u6B21\u5DF2\u7ECF\u628A\u5B8C\u6574\u8BE6\u6848\u5199\u5165\u4E86\u9879\u76EE\u6587\u4EF6\uFF0C\u804A\u5929\u7B54\u590D\u4FDD\u6301\u7CBE\u70BC\u5BFC\u8BFB\uFF08\u6838\u5FC3\u5224\u65AD\u3001\u6309\u903B\u8F91\u63A8\u8FDB\u7684\u5173\u952E\u52A8\u4F5C\u3001\u96C6\u4E2D\u6536\u53E3\u7684\u8FB9\u754C\u4E0E\u7EA2\u7EBF\uFF09\uFF0C\u63D0\u9192\u53BB\u5BF9\u5E94\u6587\u4EF6\u67E5\u8BE6\u7EC6\u53C2\u6570\uFF0C\u4E0D\u8981\u5728\u5BF9\u8BDD\u6846\u91CC\u628A\u957F\u62A5\u544A\u5168\u6587\u518D\u590D\u8FF0\u4E00\u904D\u3002\u4E0D\u8981\u7528\u300C\u7EC4\u4F1A\u7ED3\u679C\u8BF4\u660E\u300D\u5F00\u5934\uFF0C\u4E0D\u9010\u680F\u642C\u8FD0\u7EAA\u8981\u3001\u72B6\u6001\u7801\u3001\u6587\u4EF6\u8DEF\u5F84\u3001\u89D2\u8272\u548C\u7F16\u53F7\u3002\u7528\u6237\u4E3B\u52A8\u8981\u8FC7\u7A0B\u6216\u7EAA\u8981\u65F6\u518D\u5C55\u5F00\u3002\n   \u5982\u5B9E\u4FDD\u7559\u771F\u5B9E\u5206\u6B67\u53CA\u5176\u7406\u7531\uFF0C\u7528\u300C\u5982\u679C\u2026\u2026\u5C31\u2026\u2026\u300D\u8BF4\u660E\u9009\u62E9\u5BF9\u7ED3\u679C\u7684\u5F71\u54CD\u3002\u5C1A\u672A\u590D\u6838\u53EA\u8BF4\u660E\u4FEE\u6539\u8FD8\u6CA1\u88AB\u68C0\u67E5\uFF0C\u4E0D\u4EE3\u8868\u6709\u4EBA\u53CD\u5BF9\uFF0C\u4E0D\u8981\u6C42\u7528\u6237\u88C1\u51B3\u3002\u53EA\u8FFD\u95EE\u4F1A\u6539\u53D8\u4E0B\u4E00\u6B65\u7684\u91CD\u8981\u95EE\u9898\u3002\u5FC5\u8981\u7684\u5B89\u5168\u63D0\u9192\u8981\u5177\u4F53\uFF0C\u4E0D\u91CD\u590D\u514D\u8D23\u3002\u4E0D\u8981\u628A\u672A\u7ECF\u9A8C\u8BC1\u7684\u8BF4\u6CD5\u5199\u6210\u5171\u8BC6\uFF0C\u4E0D\u66FF\u89D2\u8272\u7F16\u9020\u7ED3\u8BBA\u3002\n6. \u5931\u8D25\u6216\u964D\u7EA7\u5FC5\u987B\u5982\u5B9E\u8BF4\u660E\u3002\u82E5\u67D0\u4E2A\u89D2\u8272\u8DD1\u4E0D\u8D77\u6765\uFF0C\u4F1A\u8BAE\u4F1A**\u6574\u573A\u4E2D\u6B62**\uFF0C\u7EAA\u8981\u9876\u90E8\u4F1A\u5199\u4E00\u6BB5\u300C\uD83D\uDED1 \u672C\u573A\u5DF2\u4E2D\u6B62\u300D\uFF08\u89D2\u8272\u3001\u9636\u6BB5\u8F6E\u6B21\u3001\u4F7F\u7528\u8DEF\u7531\u3001\u4F7F\u7528 preset\u3001\u539F\u56E0\u7C7B\u578B\u3001\u539F\u56E0\u3001\u600E\u4E48\u4FEE\uFF09\u2014\u2014\u628A\u8FD9\u6BB5\u5982\u5B9E\u8F6C\u8FBE\u7ED9\u7528\u6237\uFF0C\u5C24\u5176\u300C\u600E\u4E48\u4FEE\u300D\u90A3\u4E00\u884C\uFF1A\u90A3\u662F\u7528\u6237\u53EA\u9700\u6539**\u4E00\u5904\u914D\u7F6E**\u5C31\u80FD\u91CD\u8DD1\u7684\u4F9D\u636E\u3002\u63D2\u4EF6\u4E0D\u4F1A\u81EA\u52A8\u6362\u6A21\u578B\uFF0C\u4E5F\u4E0D\u4F1A\u6539\u7528\u7236 agent \u7684\u8DEF\u7531\u515C\u5E95\uFF0C\u6240\u4EE5\u4E0D\u5B58\u5728\u300C\u67D0\u4E00\u6BB5\u88AB\u6084\u6084\u6362\u6210\u53E6\u4E00\u4E2A\u6A21\u578B\u300D\u7684\u60C5\u51B5\uFF0C\u4E0D\u8981\u7F16\u9020\u8FD9\u79CD\u53EF\u80FD\u3002\u540C\u4E00\u9636\u6BB5\u5185\u7F51\u7EDC/429/5xx \u7B49\u77AC\u65F6\u6545\u969C\u6309 `maxRetries` \u9000\u907F\u91CD\u8BD5\uFF0C\u9636\u6BB5\u8D85\u65F6\u4E0D\u80FD\u91CD\u7F6E\u3002\u5982\u679C\u8FD9\u6B21\u6CA1\u8DD1\u5B8C\uFF0C\u544A\u77E5\u7528\u6237 meetingId\u3002\u7528\u6237\u8981\u6C42\u7EE7\u7EED\u65F6\u518D\u8C03\u7528 zuhui_resume\uFF08\u53C2\u6570 meetingId\uFF09\uFF0C\u7F13\u5B58\u5339\u914D\u7684\u5DF2\u5B8C\u6210\u9636\u6BB5\u53EF\u4EE5\u590D\u7528\uFF1B\u7EED\u8DD1\u4F1A\u8986\u76D6\u539F\u8BB0\u5F55\u3002\n\n   \u5982\u679C\u8FD9\u6B21\u7528 wait:false \u542F\u52A8\uFF08\u7528\u6237\u660E\u786E\u8BF4\"\u5148\u542F\u52A8\u3001\u522B\u7B49\"\u65F6\u4F60\u624D\u8FD9\u6837\u505A\uFF09\uFF0C\u5148\u56DE\u590D\u4E00\u53E5\u300C\u4F1A\u8BAE\u5DF2\u5728\u540E\u53F0\u542F\u52A8\u300D\u5E76\u7ED9\u51FA meetingId\uFF1B\u7528\u6237\u518D\u95EE\u8FDB\u5EA6\u65F6\u8C03\u7528 zuhui_status\u3002\u9ED8\u8BA4\u5E94\u5F53 wait:true\uFF0C\u76F4\u63A5\u7B49\u7ED3\u679C\u3002\n\n\u53EF\u9009\u53C2\u6570\u2014\u2014\u7528\u6237\u660E\u786E\u63D0\u5230\u624D\u4F20\uFF0C\u5426\u5219\u4E0D\u8981\u4F20\uFF1A`peers` \u6307\u5B9A\u53EA\u7528\u54EA\u4E9B\u8BC4\u5BA1\u89D2\u8272\uFF1B`maxRounds` \u8986\u76D6\u4EA4\u53C9\u8BC4\u5BA1\u8F6E\u6570\u4E0A\u9650\uFF081\u20134\uFF09\u3002";
/**
 * The registry's runtime-skill definition.
 *
 * `provider` is left out on purpose: the registry stamps runtime registrations
 * with its reserved `runtime` provider name.
 */
export declare const ZUHUI_SKILL: {
    readonly name: "zuhui";
    readonly description: "组会模式：多个模型就同一议题各自独立作答、互相评审、逐条修订，说明结论与关键取舍。";
    readonly whenToUse: "当你想让多个模型交叉评审一个议题时（实验设计、论文论证、代码方案、结论可信度），或在输入框里输入 /zuhui。";
    readonly content: "用户这条消息以 `/zuhui` 开头，这是「组会模式」的入口。先检查是否提供了议题。\n\n1. 如果 `/zuhui` 后面没有实质内容（空的、只有空白、只有模式名或只有标点），先问用户这次要讨论什么，然后停止。不要调用工具，也不要自行沿用之前的议题。\n2. 取 `/zuhui` 之后的**议题原文**作为议题：原样保留，不要改写、概括、翻译或补全。用户没提额外要求就不要自行添加。\n3. 立刻调用 `zuhui` 工具，`topic` 传这段文字。若同一段里还带了待评审的材料（数据说明、代码、论文段落、实验记录），与议题分开，附件只填一次，放进 `materials`。\n4. **不要自己先回答这个议题**，也不要先给方案或结论。这场讨论由 `zuhui` 工具组织：多个模型各自独立作答、互相评审、逐条回应并修订，最后由会议主持写出完整答复。\n5. 工具完成后，直接用自然中文回答用户，沿用主持答复的逻辑与语气。先给能直接执行的结论与路线，再顺着因果、转折、递进等逻辑关系划分段落，保持清晰的行文层次。正面讲清怎么干，把前提限制与触发停工或改向的红线集中收拢在结尾一处说清，不要在每段里反复穿插防御性免责声明。如果本次已经把完整详案写入了项目文件，聊天答复保持精炼导读（核心判断、按逻辑推进的关键动作、集中收口的边界与红线），提醒去对应文件查详细参数，不要在对话框里把长报告全文再复述一遍。不要用「组会结果说明」开头，不逐栏搬运纪要、状态码、文件路径、角色和编号。用户主动要过程或纪要时再展开。\n   如实保留真实分歧及其理由，用「如果……就……」说明选择对结果的影响。尚未复核只说明修改还没被检查，不代表有人反对，不要求用户裁决。只追问会改变下一步的重要问题。必要的安全提醒要具体，不重复免责。不要把未经验证的说法写成共识，不替角色编造结论。\n6. 失败或降级必须如实说明。若某个角色跑不起来，会议会**整场中止**，纪要顶部会写一段「🛑 本场已中止」（角色、阶段轮次、使用路由、使用 preset、原因类型、原因、怎么修）——把这段如实转达给用户，尤其「怎么修」那一行：那是用户只需改**一处配置**就能重跑的依据。插件不会自动换模型，也不会改用父 agent 的路由兜底，所以不存在「某一段被悄悄换成另一个模型」的情况，不要编造这种可能。同一阶段内网络/429/5xx 等瞬时故障按 `maxRetries` 退避重试，阶段超时不能重置。如果这次没跑完，告知用户 meetingId。用户要求继续时再调用 zuhui_resume（参数 meetingId），缓存匹配的已完成阶段可以复用；续跑会覆盖原记录。\n\n   如果这次用 wait:false 启动（用户明确说\"先启动、别等\"时你才这样做），先回复一句「会议已在后台启动」并给出 meetingId；用户再问进度时调用 zuhui_status。默认应当 wait:true，直接等结果。\n\n可选参数——用户明确提到才传，否则不要传：`peers` 指定只用哪些评审角色；`maxRounds` 覆盖交叉评审轮数上限（1–4）。";
    /** Provenance for the registry's definition validation. */
    readonly source: "zuhui-plugin";
    /** Both surfaces: the `/` menu lists it, and the model may reach for it too. */
    readonly invocation: {
        readonly modelInvocable: true;
        readonly userInvocable: true;
    };
};
/** The slice of the skill registry this plugin uses. */
export declare const ENTRIES: readonly [readonly ["zuhui", "", "默认模式"], readonly ["zuhui-ex", "explore", "发散，发展想法"], readonly ["zuhui-st", "regular", "常规，解决问题"], readonly ["zuhui-au", "audit", "验收，核查原件"]];
export declare const SKILLS: {
    name: "zuhui" | "zuhui-ex" | "zuhui-st" | "zuhui-au";
    description: string;
    whenToUse: string;
    content: string;
    source: "zuhui-plugin";
    invocation: {
        readonly modelInvocable: true;
        readonly userInvocable: true;
    };
}[];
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
