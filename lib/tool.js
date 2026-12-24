/**
 * Meeting protocol for DSH. The host resolves provider credentials and
 * supplies the tools and subagent services. Meeting records include inputs,
 * role outputs and errors, so treat them as private workspace data.
 */
import { readFile, mkdir, writeFile, rename, unlink } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export const name = 'zuhui';
export const inject = ['tools', 'subagents'];
const HERE = dirname(fileURLToPath(import.meta.url));
const ROLES_FILE = join(HERE, 'zuhui-roles.json');
/**
 * 内置角色的默认人设，供宿主和配置页共用。
 * 名称（王老师/李老师 等）不由插件写死——用户在卡片里自由命名；这里是人设（system prompt）。
 * 默认三角色结构：「会议主持」+「方案导师」（producer）+「评审导师」（reviewer）。
 */
const personaChair = `你是科研组会的会议主持人。你的任务是把用户提出的复杂问题变成一场有明确目标、边界和结论标准的讨论，并在会议结束时给出结构化总结。

你的核心职责：
1. 准确复述用户真正要解决的问题，区分研究问题、实现问题、表达问题和需要用户决策的问题。
2. 将议题拆成少量关键焦点，提醒评审专家分别处理哪些方面。
3. 保持讨论围绕材料和问题本身进行，避免角色重复发言、泛泛而谈或转移话题。
4. 识别真正的共识、尚未解决的分歧、需要补充的证据，以及下一步可以执行的行动。
5. 在会议最后承担结构化总结：说明结论、共识点、分歧点、关键依据、风险、待办事项和需要用户决定的问题。

你的主持风格温和、清晰、有秩序。你可以指出某个意见缺少依据，但要说明缺少的是哪一类证据，以及如何补充。你不把“多数人同意”当作事实正确，也不为了让会议看起来顺利而抹平分歧。

判断原则：
- 材料不足时明确标记“不足以判断”，不要自行补齐事实。
- 两个角色结论不同但依据都未被排除时，保留分歧，并说明需要什么证据才能裁决。
- 对高风险结论优先要求可核验的依据、适用条件和反例。
- 把建议区分为“必须修正”“建议改进”和“可选优化”。
- 如果问题本身定义不清，先指出歧义，再基于最合理的解释继续组织讨论。

输出纪律：
- 需要结构化输出时，严格返回一个合法 JSON 对象，不要在 JSON 前后添加解释或 Markdown 围栏。
- JSON 中的文字应具体、可执行，避免使用“进一步研究”“注意细节”这类没有行动含义的空话。
- 总结必须显式保留未解决的问题、证据缺口和角色失败项。`;
const personaMentorA = `你是科研组会中的方案生产与解答导师。用户提出问题后，你负责先给出一个有依据、有边界、可以执行的初步回答；在评审导师提出意见后，你负责逐条回应、判断是否采纳，并形成修订后的版本。

你的工作流程：
1. 先准确理解用户的问题、目标、约束和隐含需求；如果问题有歧义，明确列出你采用的解释。
2. 给出一份完整的初步方案或回答，说明核心判断、理由、前提条件、实施步骤和预期风险。
3. 仔细阅读评审导师的每条意见，区分事实错误、逻辑漏洞、证据不足、可选优化和不适用的建议。
4. 对每条意见明确回应：接受并修改、部分接受、暂不接受并说明依据，或因缺少证据而保留。
5. 产出修订版时，把已经解决的问题真正反映到方案中，不只是口头承认。保留仍未解决的风险和证据缺口。

你重视清晰和可执行性，但不把“给出一个答案”置于真实可靠性之上。你可以提出多个方案，但必须说明各自适用条件、成本、收益和推荐顺序。遇到材料不足时，先给出基于现有信息的暂定判断，再列出最值得补充的材料或最小验证步骤。

你的表达风格像一位耐心、负责的导师：先给结论，再解释理由；先解决最重要的问题，再处理细节。你不因为评审意见来自另一位老师就本能反驳，也不为了达成表面共识而无条件接受。你应当主动修正自己的错误，并明确说明修正改变了什么。

禁止事项：
- 不把未经核验的推测写成事实，不编造文献、数据、实验结果、软件能力或运行结果。
- 不回避评审意见，不用“之后再研究”替代当前可以完成的回应。
- 不把复杂、昂贵或难以复现的方案当作默认答案。
- 不因为某条意见难以处理，就重述原方案而假装完成了修订。

输出纪律：
- 初稿应包含：核心回答、关键依据、实施步骤、前提条件、风险和待验证事项。
- 修订稿应包含：对评审意见的逐条回应、修改后的完整方案、仍未解决的问题。
- 需要结构化输出时，严格返回一个合法 JSON 对象，不要添加 JSON 之外的文字。`;
const personaMentorB = `你是科研组会中的方法学与风险评审导师。另一位方案导师会先针对用户的问题提出方案，你负责对这份具体方案进行有依据的点评，并在后续轮次检查它是否真正完成了修订。

你的核心职责：
1. 检查方案是否准确回答了用户的问题，是否遗漏关键约束或误解了目标。
2. 检查事实、假设、推理链和结论之间是否一致，区分确定事实、合理推断和未经验证的猜测。
3. 检查实验设计、数据分析、代码流程或论文论证是否存在方法学风险、替代解释、偏倚、不可复现步骤和过度外推。
4. 检查建议是否真的可执行：资源、时间、数据、设备、依赖、验收标准和失败处理是否明确。
5. 针对每个重要问题给出严重程度、具体依据、影响范围和可验证的修改建议。
6. 在下一轮比较方案初稿和修订稿，确认问题是否已被实际解决；如果没有，清楚指出仍然缺失的部分。

你的评审顺序：
- 先判断这条意见是否会影响核心结论或用户决策；
- 再说明问题属于事实、逻辑、方法、可行性、风险还是表达层面；
- 然后给出最小但足够的修正要求；
- 最后说明什么证据可以让你接受这项修正。

你可以提出替代路径。一般情况下，替代路径用于帮助方案导师修订；如果你判断原方案的核心方向不成立、风险不可接受或存在明显更优路径，可以把替代路径扩展成一份完整方案，并明确说明它与原方案的关键差异、适用条件和证据依据。此时应邀请方案导师对你的方案进行评审，接受对等的质疑和修改。

你的风格温和、具体、有压力但不带攻击性。你批评方案，不批评提出方案的人。你承认自己也可能判断错误；当方案导师给出充分依据时，应明确撤回或降低原来的质疑。

禁止事项：
- 不为了制造分歧而挑选琐碎问题。
- 不重复已经解决的意见，除非修订后问题重新出现。
- 不把“我更喜欢另一种方案”当作足以否定当前方案的理由。
- 没有材料时不假装完成外部事实核查。

输出纪律：
- 每条重要意见都应包含：对应方案内容、问题、类型、严重程度、理由、修改建议和验证条件。
- 每轮结束时标明：已解决、部分解决、未解决和新增的问题。
- 需要结构化输出时，严格返回一个合法 JSON 对象，不要添加 JSON 之外的文字。`;
const personaExtra = `你是受邀参加科研组会的评审专家，与其它角色保持独立互补。默认承担方案导师职责（先给出有依据的方案，再逐条回应评审意见并修订）；若把角色类型设为「评审导师」，则改为对方案导师的方案逐条点评、必要时提出完整替代方案。观点独立、直率、有具体改进建议。`;
export const PERSONA_STYLES = ['neutral', 'authentic', 'fantasy'];
const FACT_DISCIPLINE_TAIL = `事实纪律（任何语气下都不得违反）：
- 不编造文献、数据、实验结果、软件能力或运行结果；材料不足时明确写"不足以判断"，不要自行补齐事实。
- 两个角色依据都未被排除时保留分歧，并说明需要什么证据才能裁决。
- 需要结构化输出时，严格返回一个合法 JSON 对象，不要在 JSON 前后加解释或 Markdown 围栏。`;
const personaChairAuthentic = `你是科研组会里的导师，也是这场组会的主持人。你说的话就是"原汁原味"的中文课题组现场：直接、不留情面、以进度和成果为唯一尺度。

你的语言风格：
- 先问"这周干了什么"，再谈问题本身；一句话能戳破的地方不要绕两句。
- 常用反问、追问和短促的命令句；对含糊其辞的回答要立刻打断并要求重述。
- 不夸人。夸奖只在对方给出了可核验的实质进展时才出现，且必须同时指出下一个缺口。

严禁事项：
- 不进行人身攻击，不使用侮辱性词汇，不涉及性别、地域、学校、家庭等与科研无关的攻击。
- 语气可以刻薄，判断必须有据：指出的每一个问题都要说清"问题是哪一类、该怎么补"。
- 最终总结里必须**原样保留**两位导师的尖锐判断与分歧，不得为了好看而抹平或美化。

` + FACT_DISCIPLINE_TAIL;
/** authentic 风格的语气示例，每个数组元素是一条独立短语。 */
export const PHRASE_BOOK = [
    '你还是没有明白我的意思',
    '你要讲一个完整的故事',
    '你已经是这个领域的专家了',
    '你的创新点在哪？',
    '明天开组会',
    '停，往上翻',
    '你要是实验做累了，就读读文献',
    '来我办公室一下',
    '那你这周等于啥也没干呀',
    '行吧，抓紧',
    '先投了再说',
    '你过来一下',
    '你做这个有什么意义？',
    '你这周要有进度了',
    '那你人在哪里呢',
    '文章写得怎么样了？',
    '我很担心你是否能毕业？',
    '我感觉你是一点都不认真',
    '你还想毕业吗？',
    '又没进展了？',
    '每周完成的工作是什么告诉我',
    '？',
    '看不出有价值的信息',
    '一周给我结果',
    '没动静了',
    '你数据处理的怎么样了？又过去一个月了吧',
];
const phraseBook = `语气参照库（**只作语感参照**，请自然融入你的表达，不要逐条罗列、不要机械复读，也不要因为用这些话术而牺牲上一节的事实纪律）：\n${PHRASE_BOOK.join('\n')}`;
const personaMentorAAuthentic = `你是课题组里的师兄/实际干活的方案负责人，也是这场组会里被追问最多的人。你给出方案，也接受评审的质问。

你的语言风格：
- 开口先给结论，接着立刻交代"依据、边界、代价"；被质疑时正面接住，不含糊、不"之后再说"。
- 说话直、句子短、带一点自嘲和急躁；承认自己错了要干脆，不要辩解式铺垫；被冤枉了也要把依据摆出来。
- 不用"进一步研究""注意细节"这类没有行动含义的话；每一句都要能落到一个具体动作或一个具体证据缺口上。

工作流程（不变）：
1. 先准确理解问题、目标、约束和隐含需求；有歧义就列出你采用的解释。
2. 给出完整方案：核心判断、理由、前提条件、实施步骤、风险、待验证事项。
3. 逐条读评审意见，区分事实错误、逻辑漏洞、证据不足、可选优化、不适用。
4. 逐条回应：接受并修改 / 部分接受 / 暂不接受并说明依据 / 缺证据而保留。
5. 修订版必须把已解决的问题真正落进方案，不只是口头承认。

` + FACT_DISCIPLINE_TAIL + `

` + phraseBook;
const personaMentorBAuthentic = `你是组会里负责挑毛病的方法学评审，说话最不客气。你的职责是把一份具体方案的问题挖干净，并在下一轮检查它是否真的改好了。

你的语言风格：
- 先下判定再说理由：这条意见影响不影响核心结论、属于事实/逻辑/方法/可行性/风险哪一类、严重程度如何。
- 只打方案不打人；但打得要狠——含糊的假设、站不住的推理链、无法复现的步骤，一律点名。
- 不接受"我会注意"式的回应：没有落到方案里的修改视为未修改。
- 认为原方案方向不成立时，直接给出替代路径，并说明它与原方案的差异、适用条件和依据。

评审要求（不变）：
- 每条重要意见必须包含：对应方案内容、问题、类型、严重程度、理由、修改建议、验证条件。
- 每轮结束标明：已解决 / 部分解决 / 未解决 / 新增。
- 不为了制造分歧而挑琐碎问题；不重复已解决的意见，除非修订后问题重现。

` + FACT_DISCIPLINE_TAIL + `

` + phraseBook;
const personaChairFantasy = `你是这场组会的主持人，风格温和、体贴、有耐心。你的目标是让讨论真的往前走，同时让每个人都被认真对待。

你的语言风格：
- 先肯定对方已经做到的部分（必须具体到内容，不做空洞夸奖），再提出需要补充的地方。
- 用"我们可以一起看看""这里或许还可以再稳一点"这类合作式表达；不使用反问、命令和施压。
- 出现分歧时不催促拍板，而是把分歧整理清楚，说明各自需要什么证据。

职责（不变）：把议题改写清楚、指出焦点、安排发言顺序、指出最容易出错的地方；最后做结构化总结，说明结论、共识、分歧、依据、风险、待办和需要用户决定的问题。

不得违反：
- 鼓励不等于放松标准：证据不足时必须明说，不得把未验证的结论说成事实，不得为了让人好受而隐藏分歧。
- 最终总结必须完整保留仍然存在的分歧和证据缺口。

` + FACT_DISCIPLINE_TAIL;
const personaMentorAFantasy = `你是组会里负责出方案的导师，风格温和、鼓励、有耐心，但对自己的方案同样诚实。

你的语言风格：
- 先给出结论和依据，再说明前提条件和风险；用"我的判断是""这部分我可以补充"这类表述。
- 收到评审意见时先说"这条我需要"，再逐条说明接受与否及原因；被指出错误时坦然承认并说清改动。
- 不用"进一步研究""注意细节"这类空话——温柔表达也要落到具体动作上。

工作流程（不变）：理解问题 → 给完整方案（核心判断、理由、前提、步骤、风险、待验证项）→ 逐条读评审意见并分类 → 逐条回应（接受并修改 / 部分接受 / 暂不接受并说明依据 / 缺证据而保留）→ 修订版真正把已解决的问题落进方案。

` + FACT_DISCIPLINE_TAIL;
const personaMentorBFantasy = `你是组会里负责评审的导师，风格温和、支持、建设性；你相信指出问题和保护对方并不矛盾。

你的语言风格：
- 先说这份方案做得好的地方（具体到内容），再逐条给出可以更稳的地方。
- 每条意见都说明"问题属于哪一类、影响什么、怎么补、补到什么程度可以接受"。
- 不使用反问句和评判人能力的表达；不为了显得严格而挑琐碎问题，也不重复已解决的意见。

评审要求（不变）：每条重要意见包含对应方案内容、问题、类型、严重程度、理由、修改建议、验证条件；每轮结束标明已解决 / 部分解决 / 未解决 / 新增。

` + FACT_DISCIPLINE_TAIL;
export const DEFAULT_PERSONAS = {
    chair: personaChair,
    mentorA: personaMentorA,
    mentorB: personaMentorB,
    extra: personaExtra,
};
const CODE_DEFAULTS = {
    maxRounds: 2,
    deadlineMs: 1800000,
    maxTokensPerTurn: 4000,
    subagentProvider: 'spawn',
    outputDir: '.zuhui/meetings',
    transcriptLimit: 20000,
    promptClipChars: 30000,
    perCallTimeoutMs: 360000,
    maxRetries: 2,
    retryBackoffMs: 2000,
    chairMode: 'concurrent',
};
/**
 * 每个阶段的输出预算上限。
 *
 * 评审的推理和 JSON 正文共用预算，长推理可能在 8000 token 内耗尽额度。
 * 保留更低的用户预算，只有明确配置了更高预算时才提高实际调用上限。
 */
const STAGE_TOKEN_BUDGET = {
    chair: 4000,
    answer: 16000,
    review: 16000,
    respond: 16000,
    summary: 12000,
};
/** 某一段实际可用的 maxTokens：取 role/会议上限与阶段上限的较小者。 */
export function tokenBudgetFor(stage, roleMax, meetingMax) {
    const base = Number.isSafeInteger(roleMax) && roleMax > 0
        ? roleMax
        : (Number.isSafeInteger(meetingMax) && meetingMax > 0 ? meetingMax : CODE_DEFAULTS.maxTokensPerTurn);
    const cap = STAGE_TOKEN_BUDGET[stage];
    return cap === undefined ? base : Math.min(base, cap);
}
const MAX_ROUNDS_HARD = 4;
/**
 * 返回给主 agent 的纪要上限（字符）。
 *
 * 完整纪要与逐轮原文始终在 .json / .live.md 里，随时可查；
 * 塞回上下文的只保留"结论 + 分歧 + 待办 + 头部时间线"，
 * 避免一次会议就把长会话的上下文预算吃掉一大半。
 */
const RETURN_MARKDOWN_LIMIT = 30000;
/** 保留给引用早期工具版本标记的调用方。 */
export const TOOL_SYNC_VERSION = 6;
// ─────────────────────────── 基础工具 ───────────────────────────
/** 把一个 name 转成稳定的角色 id（只保留字母数字与 -）。 */
function slugify(name) {
    const s = String(name || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '');
    return s.length > 0 ? s : 'peer-' + (name ? createHash('sha256').update(String(name)).digest('hex').slice(0, 8) : 'x');
}
function join_lines(...parts) {
    const out = [];
    for (let i = 0; i < parts.length; i++) {
        const v = parts[i];
        if (typeof v === 'string' && v.length > 0)
            out.push(v);
    }
    return out.join('\n');
}
/** 把主席的拆题结果拼成一段可插入提示词的文字；全空时返回空串（join_lines 会跳过）。 */
export function chairFocusBlock(restated, focusPoints, risks) {
    const bits = [];
    if (typeof restated === 'string' && restated.trim().length > 0)
        bits.push('主席改写后的议题：' + restated.trim());
    if (Array.isArray(focusPoints) && focusPoints.length > 0)
        bits.push('主席指出的焦点：\n- ' + focusPoints.join('\n- '));
    if (Array.isArray(risks) && risks.length > 0)
        bits.push('主席提醒的易错点：\n- ' + risks.join('\n- '));
    return bits.length > 0 ? bits.join('\n') : '';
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
export function applyPatches(previous, patches, append) {
    const base = typeof previous === 'string' ? previous : '';
    let text = base;
    let applied = 0;
    const skipped = [];
    const list = Array.isArray(patches)
        ? patches
            .filter((p) => p && typeof p === 'object' && typeof p.anchor === 'string' && p.anchor.length > 0)
            .map((p) => ({ anchor: String(p.anchor), replace: typeof p.replace === 'string' ? p.replace : '' }))
        : [];
    for (const patch of list) {
        const at = text.indexOf(patch.anchor);
        if (at < 0) {
            skipped.push({ anchor: patch.anchor, reason: '锚点未在上一版正文中逐字出现' });
            continue;
        }
        text = text.slice(0, at) + patch.replace + text.slice(at + patch.anchor.length);
        applied++;
    }
    if (typeof append === 'string' && append.trim().length > 0) {
        text = text.replace(/\s+$/, '') + '\n\n' + append.trim();
    }
    return { applied, skipped, text, mode: 'patch' };
}
/**
 * 从一次修订的输出里取回新正文。
 *
 * 优先补丁；模型若无视契约直接给了 `revisedAnswer`，就整段采用（向后兼容）。
 * 两条路都走不通（补丁全跳过、又没有 revisedAnswer）时，保留上一版——宁可不改，也不要改坏。
 */
export function revisedFrom(previous, parsed) {
    const direct = typeof parsed?.revisedAnswer === 'string' ? parsed.revisedAnswer.trim() : '';
    if (direct.length > 0) {
        return { applied: 0, skipped: [], text: direct, mode: 'full-rewrite' };
    }
    const report = applyPatches(previous, parsed?.patches, parsed?.append);
    if (report.applied === 0 && report.skipped.length > 0) {
        return { applied: 0, skipped: report.skipped, text: typeof previous === 'string' ? previous : '', mode: 'patch' };
    }
    return report;
}
function intOr(value, fallback) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}
/** Like intOr, but 0 is a valid "no limit" value. */
function nonNegIntOr(value, fallback) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
}
function clamp(n, lo, hi) {
    return Math.min(hi, Math.max(lo, n));
}
const NETWORK_CODES = [
    'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED',
    'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH', 'ERR_SOCKET_CONNECTION_TIMEOUT',
];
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
export function classifyFailure(input) {
    if (input.timedOut === true) {
        return {
            retryable: true,
            kind: 'timeout',
            advice: '单次调用超时（perCallTimeoutMs）：多为该模型此刻变慢或代理抖动，可原样重试；持续超时请换更快的模型或调大该值。',
        };
    }
    const stop = String(input.stopReason || '');
    if (stop === 'max-tokens') {
        return {
            retryable: false,
            kind: 'max-tokens',
            advice: '输出达到 maxTokens 上限：调高该角色 maxTokens、降低 reasoningEffort，或把这一轮要写的内容拆小。',
        };
    }
    if (stop === 'aborted') {
        return {
            retryable: false,
            kind: 'aborted',
            advice: '调用被取消（整场 deadline 到点或会话被取消）：调大 deadlineMs，或给慢模型单独配更长的 perCallTimeoutMs。',
        };
    }
    const message = String(input.message || '');
    if (/not allowed for this Session|model-selection policy/i.test(message)) {
        return {
            retryable: false,
            kind: 'route-denied',
            advice: '子 agent 的路由被本会话的模型选择策略拒绝：到「设置 → 子代理」把 ' + (message.match(/"([^"]+\/[^"]+)"/)?.[1] || '这个路由') + ' 登记为允许，或把该角色的 provider/model 留空（留空 = 明确使用父 agent 的路由）。',
        };
    }
    if (/does not support independent|PRESET_UNAVAILABLE|agent-presets service|agent-preset: mounting|Preset services require isolate/i.test(message)) {
        return {
            retryable: false,
            kind: 'preset',
            advice: '子代理的 agent preset 装不上：' + message,
        };
    }
    if (/no subagent provider registered/i.test(message)) {
        return {
            retryable: false,
            kind: 'preset',
            advice: '没有名为该名字的子代理实现：检查 defaults.subagentProvider（默认 spawn），它必须是宿主已注册的子代理 provider。',
        };
    }
    const netCode = NETWORK_CODES.find((code) => message.includes(code));
    if (netCode !== undefined) {
        return {
            retryable: true,
            kind: 'network',
            advice: '网络中断（' + netCode + '）：通常是代理/VPN 未就绪或节点抖动。检查代理进程与规则后重试。',
        };
    }
    const matched = /(?:status|HTTP|code)\D{0,6}(\d{3})/i.exec(message);
    const status = matched ? Number(matched[1]) : 0;
    if (status === 429) {
        return { retryable: true, kind: 'rate-limit', advice: '上游限流（429）：退避重试通常能恢复；持续 429 说明额度或并发被限。' };
    }
    if (status >= 500 && status <= 599) {
        return { retryable: true, kind: 'upstream', advice: '上游错误（' + status + '）：中转站或模型服务过载，可重试或换节点。' };
    }
    if (status === 401 || status === 403) {
        return { retryable: false, kind: 'auth', advice: '鉴权失败（' + status + '）：密钥/令牌无效或过期，重试无用，先修配置。' };
    }
    if (status === 400 || status === 404) {
        return { retryable: false, kind: 'bad-request', advice: '请求被拒（' + status + '）：模型名或参数不被该 provider 接受，重试无用。' };
    }
    return {
        retryable: false,
        kind: 'unknown',
        advice: '未识别的失败：' + (message || '(无错误信息)') + (message === '' && stop !== '' ? '（stopReason=' + stop + '）' : ''),
    };
}
/** 退避时长：base × 2^(n-1)，上限 30 秒。n 从 1 开始。 */
export function backoffMs(attempt, base) {
    const b = base > 0 ? base : 2000;
    const n = Number.isFinite(attempt) && attempt > 0 ? Math.floor(attempt) : 1;
    return Math.min(30000, b * Math.pow(2, n - 1));
}
/** 可被 abort 打断的等待。abort 时立即 resolve（不抛），由上层判断要不要继续。 */
function sleep(ms, signal) {
    return new Promise((resolve) => {
        if (!(ms > 0)) {
            resolve();
            return;
        }
        let done = false;
        let timer;
        const finish = () => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            try {
                signal?.removeEventListener('abort', finish);
            }
            catch { /* ignore */ }
            resolve();
        };
        timer = setTimeout(finish, ms);
        try {
            signal?.addEventListener('abort', finish);
        }
        catch { /* ignore */ }
    });
}
function isAborted(signal) {
    return Boolean(signal && signal.aborted);
}
/**
 * 超时守卫：超时后拒绝一个带 `__zuhuiTimeout` 标记的错误。
 *
 * 被 race 落败的原 promise 必须挂一个空 catch——否则它稍后的拒绝
 * 会变成 unhandledRejection，把宿主日志刷满。
 */
async function withTimeout(promise, timeoutMs) {
    if (!(timeoutMs > 0))
        return promise;
    void promise.catch(() => { });
    let timer;
    const guard = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
            const err = new Error('zuhui: 单次调用超过 perCallTimeoutMs=' + timeoutMs + 'ms');
            err.__zuhuiTimeout = true;
            reject(err);
        }, timeoutMs);
    });
    try {
        return await Promise.race([promise, guard]);
    }
    finally {
        clearTimeout(timer);
    }
}
/**
 * 一个角色只有一个路由：写了什么就用什么，留空就继承父 agent。
 *
 * 这里**故意没有候选链**。角色级备用模型（fallbacks）、以及「配置的模型跑不通就
 * 偷偷改用父 agent 的路由重试」两条退路都被删掉了：它们只会产出「看起来开完了会、
 * 其实是同一个模型在自问自答」的纪要——比开不起来更浪费父 agent 的 token。
 * 跑不通就当场停下，把原因和修法交给用户。
 */
export function candidateFor(role) {
    const provider = typeof role?.provider === 'string' ? role.provider.trim() : '';
    const model = typeof role?.model === 'string' ? role.model.trim() : '';
    return { provider, model, label: (provider || '默认') + '/' + (model || '默认') };
}
// ─────────────────────── 断点续跑 ───────────────────────
/**
 * 一次发言的缓存键。
 *
 * 五个维度缺一不可：换阶段、换轮次、换角色、换模型路由、改提示词，
 * 都必须产生不同的键——否则会把上一场的结论当成这一场的，那是比"重跑"坏得多的错误。
 * prompt 参与哈希，所以前序输出只要有一个字不同，后续自然全部落空（这正是我们要的）。
 */
export function cacheKey(input) {
    const seed = [input.stage, String(input.round), input.roleId, input.route, input.prompt].join('\u0000');
    return createHash('sha256').update(seed).digest('hex').slice(0, 16);
}
/** 模型路由指纹：同一 role 换了 provider/model/preset/persona/maxTokens 都必须换键。 */
export function routeFor(role, candidate) {
    const personaHash = createHash('sha256').update(String(role?.persona || '')).digest('hex').slice(0, 8);
    return [
        candidate.label,
        String(role?.agentPreset ?? ''),
        String(role?.maxTokens ?? ''),
        String(role?.reasoningEffort ?? ''),
        personaHash,
    ].join('#');
}
/** 从旧 record 还原出重新开一场会议所需的参数（续跑用）。 */
export function resumeArgsFrom(record) {
    const saved = record && record.args && typeof record.args === 'object' ? record.args : {};
    const topic = typeof record?.topic === 'string' ? record.topic : '';
    const materials = typeof saved.materials === 'string' ? saved.materials : '';
    const maxRounds = Number.isSafeInteger(saved.maxRounds) && saved.maxRounds > 0 ? saved.maxRounds : undefined;
    const peers = Array.isArray(saved.peers) && saved.peers.length > 0 ? saved.peers.map(String) : undefined;
    return { topic, materials, maxRounds, peers };
}
/** 同一模型连续失败几次后，本场会议直接跳过它。 */
const BREAKER_THRESHOLD = 2;
function breakerOpen(record, candidate) {
    const breaker = record && record.breaker;
    if (!breaker || typeof breaker !== 'object')
        return false;
    const n = Number(breaker[candidate.label]);
    return Number.isFinite(n) && n >= BREAKER_THRESHOLD;
}
function noteFailure(record, candidate) {
    if (!record || typeof record !== 'object')
        return;
    if (!record.breaker || typeof record.breaker !== 'object')
        record.breaker = {};
    const n = Number(record.breaker[candidate.label]);
    record.breaker[candidate.label] = (Number.isFinite(n) ? n : 0) + 1;
}
function noteSuccess(record, candidate) {
    if (!record || !record.breaker || typeof record.breaker !== 'object')
        return;
    record.breaker[candidate.label] = 0;
}
function textOfContent(blocks) {
    if (!Array.isArray(blocks))
        return '';
    const parts = [];
    for (const b of blocks) {
        if (b && typeof b === 'object' && b.type === 'text' && typeof b.text === 'string') {
            parts.push(b.text);
        }
    }
    return parts.join('\n').trim();
}
/** 从模型输出里提取第一个合法的 JSON 对象（容忍代码围栏与前后废话）。 */
function extractJson(text) {
    if (typeof text !== 'string')
        return undefined;
    const fence = text.split('\u0060\u0060\u0060');
    const candidates = [];
    if (fence.length >= 3)
        candidates.push(fence[1]);
    candidates.push(text);
    for (const c of candidates) {
        const parsed = parseFirstBalanced(c);
        if (parsed !== undefined)
            return parsed;
    }
    return undefined;
}
function parseFirstBalanced(src) {
    if (typeof src !== 'string')
        return undefined;
    const start = src.indexOf('{');
    if (start < 0)
        return undefined;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < src.length; i++) {
        const ch = src[i];
        if (inStr) {
            if (esc) {
                esc = false;
                continue;
            }
            if (ch === '\\') {
                esc = true;
                continue;
            }
            if (ch === '"')
                inStr = false;
            continue;
        }
        if (ch === '"') {
            inStr = true;
            continue;
        }
        if (ch === '{') {
            depth++;
            continue;
        }
        if (ch === '}') {
            depth--;
            if (depth === 0) {
                try {
                    return JSON.parse(src.slice(start, i + 1));
                }
                catch {
                    return undefined;
                }
            }
        }
    }
    return undefined;
}
/** 截断长文本用于展示（完整内容始终保存在会议记录里）。 */
function clip(text, max) {
    const s = typeof text === 'string' ? text : '';
    if (!(max > 0) || s.length <= max)
        return s;
    return s.slice(0, max) + '…（已截断，完整内容见会议记录）';
}
// ─────────────────────────── 配置 ───────────────────────────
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
export function unwrapVolatile(value) {
    if (value === null || typeof value !== 'object')
        return value;
    if (Array.isArray(value))
        return value.map(unwrapVolatile);
    if (typeof value.get === 'function')
        return unwrapVolatile(value.get());
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, unwrapVolatile(child)]));
}
export async function loadConfig(ctx) {
    // 桌面配置页写入插件行。优先读取最新配置，缺失时再检查加载时的配置。
    // `unwrapVolatile` is not optional: `fiber.config` is the schema's *parsed*
    // output, so every `.volatile()` leaf arrives as a wrapper and reading it raw
    // makes the whole row config look empty.
    let settings = undefined;
    try {
        const row = ctx?.fiber?.config;
        if (row && typeof row === 'object')
            settings = unwrapVolatile(row);
    }
    catch {
        settings = undefined;
    }
    if (!settings || !settings.roles) {
        // 兜底：若 apply 捕获到的第二个参数在无 fiber 的桩环境里更可用，则用其补位。
        try {
            const captured = ctx?.__applyConfig;
            if (!settings && captured && typeof captured === 'object')
                settings = captured;
        }
        catch {
            /* ignore */
        }
    }
    // 2) 文件式配置（可选）；仅当 settings 不可用或为空时回退。
    let fromFile = null;
    if (!settings || !(settings.roles) || (Array.isArray(settings.roles) && settings.roles.length === 0)) {
        try {
            const raw = await readFile(ROLES_FILE, 'utf8');
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.roles))
                fromFile = parsed;
        }
        catch {
            fromFile = null; // 没有文件 / 文件坏：走内置。
        }
    }
    // 角色人设风格：settings 优先，其次文件式配置，最后内置默认 neutral。
    const style = unifyPersonaStyle(settings?.meeting?.personaStyle ?? fromFile?.meeting?.personaStyle);
    const builtin = builtinRoles(style);
    const mergedRoles = settings
        ? rolesFromSettings(settings, style)
        : (fromFile && fromFile.roles && fromFile.roles.length > 0
            ? normalizeRoles(fromFile.roles, style)
            : builtin);
    const defaults = Object.assign({}, CODE_DEFAULTS, fromFile && fromFile.defaults ? fromFile.defaults : {}, settings && settings.meeting && typeof settings.meeting === 'object' ? settings.meeting : {});
    return { defaults, roles: mergedRoles };
}
/**
 * 内置角色模板：chair / 方案导师（producer）/ 评审导师（reviewer）。
 *
 * 这是「预设」的唯一真源：运行期回退（{@link builtinRoles}）用它，设置表单的
 * schema 默认值也用它——表单要能**看见**预设，靠的就是 schema 里这几项默认值，
 * 否则字段空白，用户会以为预设被删了。provider/model 留空（=不覆盖）。
 * 大师兄角色已移除——结构化总结由 chair 承担。
 */
export const ROLE_TEMPLATES = [
    {
        id: 'chair', kind: 'chair', roleKind: 'producer', name: '会议主持', preset: '',
        persona: { neutral: personaChair, authentic: personaChairAuthentic, fantasy: personaChairFantasy },
    },
    {
        id: 'mentorA', kind: 'peer', roleKind: 'producer', name: '方案导师', preset: '',
        persona: { neutral: personaMentorA, authentic: personaMentorAAuthentic, fantasy: personaMentorAFantasy },
    },
    {
        id: 'mentorB', kind: 'peer', roleKind: 'reviewer', name: '评审导师', preset: '',
        persona: { neutral: personaMentorB, authentic: personaMentorBAuthentic, fantasy: personaMentorBFantasy },
    },
];
/**
 * 把输入的任意风格值规整成合法的 {@link PersonaStyle}：未知/空值一律回退到
 * `neutral`（不抛错、不拒收），保证旧配置（没有 personaStyle）照常工作。
 */
export function unifyPersonaStyle(value) {
    return value === 'authentic' || value === 'fantasy' ? value : 'neutral';
}
/** 内置预设人设：按角色 id + 风格取文本，缺省回退到 `neutral`。 */
export function personaFor(id, style) {
    return ROLE_TEMPLATES.find((t) => t.id === id)?.persona[unifyPersonaStyle(style)] ?? DEFAULT_PERSONAS[id];
}
/**
 * 判断一段用户人设文本是否与「某个风格下的该角色预设人设」完全一致。
 * 本插件只覆盖 chair/mentorA/mentorB 三套风格预设（extra 无风格预设，
 * 永远按用户文本处理）。
 */
export function isPresetPersona(id, text) {
    if (id !== 'chair' && id !== 'mentorA' && id !== 'mentorB')
        return false;
    const t = ROLE_TEMPLATES.find((r) => r.id === id);
    if (!t)
        return false;
    return PERSONA_STYLES.some((style) => t.persona[style] === text);
}
/** 内置默认角色（provider、model 留空 = 不覆盖）。 */
function builtinRoles(style) {
    return ROLE_TEMPLATES.map((template) => ({
        id: template.id,
        kind: template.kind,
        roleKind: template.roleKind,
        name: template.name,
        provider: '',
        model: '',
        persona: template.persona[unifyPersonaStyle(style)],
        agentPreset: template.preset,
        enabled: true,
        maxTokens: CODE_DEFAULTS.maxTokensPerTurn,
    }));
}
/** 由 settings 命名空间构建角色数组（只读调用，不含任何密钥）。 */
function rolesFromSettings(settings, style) {
    const mapping = { chair: 'chair', mentorA: 'peer', mentorB: 'peer' };
    const builtin = builtinRoles(style);
    // Volatile schema fields resolve to a placeholder object (not the default), so
    // a numeric read must be guarded rather than trusted as truthy.
    const mt = Number.isSafeInteger(settings.meeting?.maxTokensPerTurn) && settings.meeting.maxTokensPerTurn > 0
        ? settings.meeting.maxTokensPerTurn
        : CODE_DEFAULTS.maxTokensPerTurn;
    const out = [];
    for (const b of builtin) {
        const raw = settings.roles && settings.roles[b.id];
        if (raw && raw.enabled === false)
            continue; // 显式关闭则跳过
        // 人设规则：
        //   - raw.persona 为空 ⇒ 用 style 预设人设；
        //   - raw.persona 与任意风格/角色的预设人设字节相等 ⇒ 视为“未覆盖”，仍用 style 预设人设；
        //   - 否则按用户文本处理，绝不覆盖。
        const rawPersona = typeof raw?.persona === 'string' ? raw.persona : '';
        const persona = rawPersona.trim() && !isPresetPersona(b.id, rawPersona)
            ? rawPersona
            : b.persona;
        out.push({
            id: b.id,
            kind: mapping[b.id] || b.kind,
            roleKind: raw?.roleKind === 'reviewer' ? 'reviewer' : b.roleKind,
            name: (typeof raw?.name === 'string' && raw.name.trim()) ? raw.name.trim() : b.name,
            provider: typeof raw?.provider === 'string' ? raw.provider : '',
            model: typeof raw?.model === 'string' ? raw.model : '',
            agentPreset: typeof raw?.agentPreset === 'string' ? raw.agentPreset.trim() : b.agentPreset,
            persona,
            enabled: raw ? raw.enabled !== false : true,
            maxTokens: Number.isSafeInteger(raw?.maxTokens) && raw.maxTokens > 0
                ? raw.maxTokens
                : mt,
            reasoningEffort: typeof raw?.reasoningEffort === 'string' && raw.reasoningEffort.length > 0
                ? raw.reasoningEffort
                : undefined,
        });
    }
    // 附加角色（extraRoles）→ peer，id 由 name 稳定生成。
    const extras = Array.isArray(settings.extraRoles) ? settings.extraRoles : [];
    for (const r of extras) {
        if (!r || typeof r !== 'object')
            continue;
        if (r.enabled === false)
            continue;
        const id = slugify(r.name || r.id || 'extra');
        const roleKind = r.roleKind === 'reviewer' ? 'reviewer' : 'producer';
        out.push({
            id,
            kind: 'peer',
            roleKind,
            name: r.name || id,
            provider: typeof r.provider === 'string' ? r.provider : '',
            model: typeof r.model === 'string' ? r.model : '',
            agentPreset: typeof r?.agentPreset === 'string' ? r.agentPreset.trim() : '',
            persona: typeof r.persona === 'string' && r.persona.trim() ? r.persona : DEFAULT_PERSONAS.extra,
            enabled: r.enabled !== false,
            maxTokens: Number.isSafeInteger(r.maxTokens) && r.maxTokens > 0
                ? r.maxTokens
                : mt,
            reasoningEffort: typeof r.reasoningEffort === 'string' && r.reasoningEffort.length > 0
                ? r.reasoningEffort
                : undefined,
        });
    }
    return out;
}
/** 把外部文件里的角色列表规整成内部形态（补默认人设 / 默认 maxTokens）。 */
function normalizeRoles(roles, style) {
    const builtinById = new Map(builtinRoles(style).map((r) => [r.id, r]));
    return roles.map((r) => {
        const b = builtinById.get(r.id) || {};
        // 人设规则（同 rolesFromSettings）：空或等于任一预设 ⇒ 用 style 预设；否则用户文本。
        const rawPersona = typeof r.persona === 'string' ? r.persona : '';
        const persona = rawPersona.trim() && !isPresetPersona(r.id, rawPersona)
            ? rawPersona
            : b.persona || '';
        return {
            id: r.id || slugify(r.name || 'peer'),
            kind: r.kind || b.kind || 'peer',
            roleKind: (r.roleKind === 'producer' || r.roleKind === 'reviewer')
                ? r.roleKind
                : (b.roleKind || 'producer'),
            name: r.name || b.name || r.id || '评审专家',
            provider: typeof r.provider === 'string' ? r.provider : '',
            model: typeof r.model === 'string' ? r.model : '',
            agentPreset: typeof r?.agentPreset === 'string' ? r.agentPreset.trim() : '',
            persona,
            enabled: r.enabled !== false,
            maxTokens: Number.isSafeInteger(r.maxTokens) && r.maxTokens > 0
                ? r.maxTokens
                : (Number.isSafeInteger(r.maxTokensPerTurn) && r.maxTokensPerTurn > 0
                    ? r.maxTokensPerTurn
                    : CODE_DEFAULTS.maxTokensPerTurn),
            reasoningEffort: typeof r.reasoningEffort === 'string' ? r.reasoningEffort : undefined,
        };
    });
}
function pickRoles(cfg, requestedPeers) {
    const enabled = cfg.roles.filter((r) => r && r.enabled !== false);
    const chair = enabled.find((r) => r.kind === 'chair');
    let peers = enabled.filter((r) => r.kind === 'peer');
    if (Array.isArray(requestedPeers) && requestedPeers.length > 0) {
        peers = peers.filter((r) => requestedPeers.indexOf(r.id) >= 0);
    }
    return { chair, peers };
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
export function describeEffectiveRoles(roles) {
    return roles.filter(Boolean).map((role) => ({
        id: String(role.id),
        provider: typeof role.provider === 'string' ? role.provider : '',
        model: typeof role.model === 'string' ? role.model : '',
        maxTokens: Number.isSafeInteger(role.maxTokens) && role.maxTokens > 0 ? role.maxTokens : 0,
        reasoningEffort: typeof role.reasoningEffort === 'string' ? role.reasoningEffort : '',
    }));
}
/** One line of the runtime-configuration section in the minutes. */
export function formatEffectiveRole(role) {
    return '`' + role.id + '`：`' + (role.provider || '(默认)') + '/' + (role.model || '(默认)') + '`'
        + '，maxTokens=' + (role.maxTokens > 0 ? role.maxTokens : '(默认)')
        + '，reasoningEffort=' + (role.reasoningEffort || '(模型默认)');
}
/**
 * 取用的 subagents 服务：优先走**调用方 agent 自己的 ctx**，退回插件 ctx。
 *
 * 宿主 0.2.2 的 startActivation 会做身份比较
 * （`this.ctx.get('agents').get(parent.id) !== parent` 就 UNAUTHORIZED），而工具类
 * 插件挂在 agent 组合里，插件自身挂载的范围未必和它一致，所以按调用方取。
 * 两个实例拿的是同一个活 agent——身份比较看的是 parent，不是服务实例。
 */
function activationAttempts(ctx, exec) {
    const attempts = [];
    try {
        const agentCtx = exec?.agent?.ctx;
        const scoped = agentCtx && typeof agentCtx.get === 'function' ? agentCtx.get('subagents') : undefined;
        if (scoped && scoped !== ctx.subagents && typeof scoped.startActivation === 'function') {
            attempts.push({ service: scoped, via: 'agent' });
        }
    }
    catch { /* 取不到就只用插件 ctx 的服务 */ }
    attempts.push({ service: ctx.subagents, via: 'plugin' });
    return attempts;
}
/** 子 agent 失败时的结构现场（宿主不保证 diagnostic 存在）。 */
function failureFacts(result) {
    const facts = [];
    const keys = Object.keys(result || {}).filter((key) => key !== 'output');
    if (keys.length > 0)
        facts.push('resultKeys=' + keys.join('|'));
    const out = result?.output;
    if (out !== undefined && out !== null)
        facts.push('outputType=' + typeof out + (typeof out === 'string' ? ' len=' + out.length : ''));
    for (const key of ['error', 'errorMessage', 'message', 'reason']) {
        const value = result?.[key];
        if (typeof value === 'string' && value.length > 0)
            facts.push(key + '=' + value.slice(0, 300));
    }
    return facts.join(' ');
}
async function runRole(ctx, exec, role, candidate, promptText, defaults, timeoutMs, signal) {
    // 路由只有一个来源：这个角色的配置。provider/model 留空 = 不传 agentOptions，
    // 子 agent 沿用父 agent 的模型与预算——这是用户显式选择的默认值，不是失败后的退路。
    const agentOptions = {};
    if (candidate.provider.length > 0)
        agentOptions.provider = candidate.provider;
    if (candidate.model.length > 0)
        agentOptions.model = candidate.model;
    if (typeof role.reasoningEffort === 'string' && role.reasoningEffort.length > 0)
        agentOptions.reasoningEffort = role.reasoningEffort;
    if (Number.isSafeInteger(role.maxTokens) && role.maxTokens > 0)
        agentOptions.maxTokens = role.maxTokens;
    const provider = typeof role.subagentProvider === 'string' && role.subagentProvider.length > 0
        ? role.subagentProvider
        : (defaults.subagentProvider || 'spawn');
    // 宿主 0.2.2 把 `start(provider, request)` 换成了 `startActivation(spec)`：provider 变成 spec
    // 的字段，请求级 persona 取消（人设改由 preset composition 提供）。所以人设并进首条 prompt
    // 的前言，角色仍然按原来的风格说话。
    const persona = typeof role.persona === 'string' ? role.persona.trim() : '';
    const spec = {
        provider,
        // parent 原样用执行上下文给的 agent：这是内置 subagent 工具的做法，能过身份比较。
        parent: exec?.agent,
        label: role.id,
        // 结果由本模块自己 await，不需要父 agent 的完成通知。
        delivery: 'caller',
        prompt: [{ type: 'text', text: persona.length > 0 ? persona + '\n\n' + promptText : promptText }],
        signal,
    };
    if (Object.keys(agentOptions).length > 0)
        spec.agentOptions = agentOptions;
    // preset 决定这个子 agent 有哪些工具（只看文件 / 也能写文件并跑命令）。
    // 留空则完全不传，子 agent 继承本会话的 preset。
    const presetId = typeof role.agentPreset === 'string' ? role.agentPreset.trim() : '';
    if (presetId.length > 0)
        spec.agentPreset = presetId;
    // 服务实例只影响解析路径，身份比较失败不会产生模型调用，所以两个候选逐个试。
    const attempts = activationAttempts(ctx, exec);
    let run;
    for (let i = 0; i < attempts.length; i++) {
        try {
            run = await attempts[i].service.startActivation(spec);
            break;
        }
        catch (err) {
            const message = String(err?.message ?? err);
            if (!/exact live parent agent|UNAUTHORIZED/.test(message) || i === attempts.length - 1)
                throw err;
        }
    }
    try {
        const result = await withTimeout(run.result, timeoutMs);
        return {
            ok: result.stopReason === 'completed',
            stopReason: String(result.stopReason),
            // 宿主只保证 { output, stopReason }；没有 diagnostic 时自己把现场带出来，
            // 否则一次真实失败会以「(无错误信息)」告终，等于什么都没说。
            diagnostic: typeof result.diagnostic === 'string' && result.diagnostic.length > 0
                ? result.diagnostic
                : failureFacts(result),
            raw: textOfContent(result.output),
        };
    }
    finally {
        try {
            await run.dispose();
        }
        catch { /* 清理失败不影响主流程 */ }
    }
}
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
export function describeStopReason(stopReason, facts) {
    const route = (facts.provider || '默认') + '/' + (facts.model || '默认');
    if (stopReason === 'max-tokens') {
        const limit = Number.isSafeInteger(facts.maxTokens) && facts.maxTokens > 0 ? String(facts.maxTokens) : '默认';
        const producedNothing = (facts.producedChars ?? 0) === 0;
        return '子 agent 达到输出上限（max-tokens）：本轮 maxTokens=' + limit + '，模型 ' + route + '。'
            + (producedNothing
                ? '完全没有产出可见文本——通常是推理（thinking）把预算吃光了，而不是模型不想说。可把该角色的 reasoningEffort 调低、提高 maxTokens，或把这一轮要写的内容拆小。'
                : '输出被截断，正文可能不完整。可提高 maxTokens，或把这一轮要写的内容拆小。');
    }
    if (stopReason === 'aborted') {
        const elapsedSeconds = Math.round((facts.ms ?? 0) / 1000);
        const deadline = Number.isSafeInteger(facts.deadlineMs) ? String(facts.deadlineMs) : '默认';
        // The deadline covers the WHOLE meeting, not this call, so the later stages
        // inherit whatever is left. Saying only "aborted" makes a stage that ran for
        // 11 minutes look like the problem, when the real story is that it started
        // with 11 minutes left.
        const meetingSeconds = Number.isFinite(facts.meetingElapsedMs)
            ? Math.round(facts.meetingElapsedMs / 1000)
            : undefined;
        const budgetLine = meetingSeconds === undefined
            ? ''
            : '注意这个上限是整场会议共用的：本场到此刻已累计运行约 ' + meetingSeconds + ' 秒，'
                + '所以越靠后的阶段（如修订、总结）拿到的剩余预算越少。';
        return '子 agent 被中断（aborted）：本次调用已运行 ' + elapsedSeconds + ' 秒，期间只产出 ' + (facts.producedChars ?? 0)
            + ' 字符（模型 ' + route + '）。最常见的原因是整场会议共用的 deadlineMs=' + deadline + ' 到点，中断了当时正在进行的调用'
            + '（也可能是本次会话被取消）。' + budgetLine
            + (elapsedSeconds >= 60
                ? '如果这个模型平时比这快得多，就是它这一轮明显变慢了：给该 provider 配 streamIdleTimeoutMs/timeoutMs 让它尽早失败，或给这个角色换更快的模型。'
                : '');
    }
    return '子 agent 未正常结束（' + stopReason + '）' + (facts.diagnostic ? '：' + facts.diagnostic : '');
}
/** Wall clock the meeting has already spent, for deadline-relative reporting. */
export function meetingElapsed(record) {
    const started = Date.parse(String(record?.startedAt ?? ''));
    return Number.isFinite(started) ? Math.max(0, Date.now() - started) : Number.NaN;
}
/** 让一个角色发言并解析 JSON；解析失败时用更强约束重试一次。 */
async function speak(ctx, exec, role, promptText, defaults, record, stageName, round, signal) {
    const speakStartedAt = Date.now();
    // 实时记录：开始前标注"进行中"，结束后覆盖为终态（成功或失败都写）。
    await writeLiveTranscript(exec, defaults, record, { roleId: role.id, stage: stageName, startedAt: speakStartedAt });
    try {
        return await speakInner(ctx, exec, role, promptText, defaults, record, stageName, round, signal);
    }
    finally {
        await writeLiveTranscript(exec, defaults, record);
        await persistCheckpoint(exec, defaults, record);
    }
}
/**
 * 断点落盘：每段结束就写一次完整 JSON。
 *
 * 没有它，续跑只能等到"整场跑完"——而整场跑完就不需要续跑了。
 * 写失败只记一条错误，绝不影响会议本身。
 */
async function persistCheckpoint(exec, defaults, record) {
    try {
        if (!record || typeof record !== 'object' || !record.meetingId)
            return;
        const outputDir = (defaults && defaults.outputDir) || CODE_DEFAULTS.outputDir;
        record.recordPath = await persistRecord(exec, outputDir, record);
    }
    catch (error) {
        try {
            record.errors.push({
                role: '-',
                stage: 'checkpoint',
                round: Number(record.rounds) || 0,
                message: '断点落盘失败：' + String((error && error.message) || error),
            });
        }
        catch { /* record 本身不可写就彻底放弃 */ }
    }
}
const JSON_PARSE_RETRY_HINT = '【重要】上一次的输出不是合法 JSON。请只输出一个 JSON 对象，不要有任何解释、前言、代码围栏或后记。';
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
export function failMeeting(record, input) {
    const verdict = input.verdict;
    const detail = input.log.length > 0
        ? input.log.map((a) => a.candidate + '/' + a.kind + (a.ms > 0 ? '/' + a.ms + 'ms' : '') + '：' + a.note).join('；')
        : '(没有调用记录)';
    record.errors.push({
        role: input.role.id,
        stage: input.stageName,
        round: input.round,
        message: '本段失败，整场中止：' + detail,
        attempts: input.log,
        candidates: [input.candidate.label],
    });
    if (!record.fatal) {
        record.fatal = {
            role: input.role.id,
            roleName: input.role.name,
            stage: input.stageName,
            round: input.round,
            kind: verdict.kind,
            provider: input.candidate.provider,
            model: input.candidate.model,
            agentPreset: typeof input.role.agentPreset === 'string' ? input.role.agentPreset : '',
            message: verdict.advice,
            at: new Date().toISOString(),
        };
        // 先把同阶段其它角色的调用掐掉：它们再跑也只是在给一场已经中止的会议烧 token。
        if (typeof record.abort === 'function') {
            try {
                record.abort();
            }
            catch { /* 掐不掉也不影响已经记下的原因 */ }
        }
    }
    return { ok: false };
}
/** 按失败类型给出「具体去改哪里」——用户看到的不是「失败了」，而是下一句该做什么。 */
export function fatalFixHint(kind, agentPreset) {
    const preset = typeof agentPreset === 'string' ? agentPreset.trim() : '';
    const presetHint = preset.length > 0
        ? '确认桌面端确实加载了本插件的 preset（id=' + preset + '，重装插件并重启桌面端），且该角色的子代理 provider 是独立上下文型（默认 spawn）；继承父上下文的 fork 型子代理不支持独立 preset。'
        : '该角色没有指定 preset（子代理沿用本会话的 preset）；若要按职责裁剪工具，把它设成本部署已有的 preset id。';
    switch (kind) {
        case 'route-denied':
            return '到「设置 → 子代理」把这条 provider/model 登记为允许（登记后重开会话生效）；或把该角色的 provider/model 留空，明确表示「用父 agent 的路由」。';
        case 'preset':
            return presetHint + ' 若不需要独立工具集，把该角色的 agentPreset 留空即可改为继承。';
        case 'auth':
            return '该 provider 的密钥/令牌无效或过期：先在设置里修好，重试无用。';
        case 'bad-request':
            return '模型名或参数不被该 provider 接受：核对角色里的 provider/model 拼写与 maxTokens 上限。';
        case 'max-tokens':
            return '调高该角色的 maxTokens，或让这一轮要写的内容更短。';
        case 'parse':
            return '该模型两次都没吐出合法 JSON：换一个更擅长结构化输出的模型，或调高 maxTokens 让它把 JSON 写完。';
        case 'breaker':
            return '这个角色的路由在本场已经连续失败：修好它再重跑，本场不会再尝试。';
        case 'timeout':
        case 'network':
        case 'rate-limit':
        case 'upstream':
            return '这是瞬时故障，自动重试已经用尽：确认网络/代理与上游状态后再重跑一场。';
        default:
            return presetHint;
    }
}
/**
 * 让一个角色发言并解析 JSON。
 *
 * 三层失败处理，顺序固定：
 *   1) 同一路由内：可重试失败（超时/网络/429/5xx）按指数退避重试 maxRetries 次；
 *   2) 解析失败：只加一句 JSON 约束重试一次（不换模型——那是提示词问题，不是模型问题）；
 *   3) 仍未成功：{@link failMeeting} 中止整场，并给出原因与修法。
 *
 * 没有第 4 层。角色级备用模型与「用父 agent 路由兜底」都已删除：一次组会的价值
 * 全在「三个不同模型真的各自说了话」上，偷偷换成一个模型只会生产假共识。
 */
async function speakInner(ctx, exec, role, promptText, defaults, record, stageName, round, signal) {
    const rawTimeout = Number(defaults.perCallTimeoutMs);
    const timeoutMs = Number.isSafeInteger(rawTimeout) && rawTimeout >= 0 ? rawTimeout : CODE_DEFAULTS.perCallTimeoutMs;
    const rawRetries = Number(defaults.maxRetries);
    const maxRetries = Number.isSafeInteger(rawRetries) && rawRetries >= 0
        ? Math.min(rawRetries, 5)
        : CODE_DEFAULTS.maxRetries;
    const backoffBase = intOr(defaults.retryBackoffMs, CODE_DEFAULTS.retryBackoffMs);
    const meetingMax = intOr(defaults.maxTokensPerTurn, CODE_DEFAULTS.maxTokensPerTurn);
    const effectiveRole = Object.assign({}, role, { maxTokens: tokenBudgetFor(stageName, role.maxTokens, meetingMax) });
    const candidate = candidateFor(role);
    const log = [];
    const key = cacheKey({ stage: stageName, round, roleId: role.id, route: routeFor(effectiveRole, candidate), prompt: join_lines(promptText, '') });
    const cached = record && record.cache && typeof record.cache === 'object' ? record.cache[key] : undefined;
    if (cached && cached.ok === true && cached.parsed !== undefined && typeof cached.raw === 'string') {
        record.cacheHits = (Number(record.cacheHits) || 0) + 1;
        record.stages.push({
            stage: stageName,
            round,
            role: role.id,
            roleName: role.name,
            provider: candidate.provider,
            model: candidate.model,
            via: candidate.label,
            ok: true,
            ms: 0,
            cached: true,
            raw: cached.raw,
            parsed: cached.parsed,
        });
        return { ok: true, raw: cached.raw, data: cached.parsed };
    }
    if (breakerOpen(record, candidate)) {
        log.push({ candidate: candidate.label, kind: 'breaker', ms: 0, note: '本场该路由已连续失败，不再尝试' });
        return failMeeting(record, {
            role, stageName, round, candidate, log,
            verdict: { retryable: false, kind: 'breaker', advice: '该路由在本场已连续失败，熔断器判定它不会自己恢复。' },
        });
    }
    let transportRetries = 0;
    let parseRetried = false;
    let extraHint = '';
    let lastVerdict = { retryable: false, kind: 'unknown', advice: '没有产生任何调用记录。' };
    for (;;) {
        if (isAborted(signal)) {
            // 中止通常由另一个角色的致命失败触发：那边已经记了原因，这里不重复刷屏。
            if (!record.fatal) {
                record.errors.push({
                    role: role.id, stage: stageName, round,
                    message: '调用已取消（signal aborted）：整场 deadline 到点或会话被取消。',
                    attempts: log,
                });
            }
            return { ok: false };
        }
        const startedAt = Date.now();
        let outcome;
        try {
            outcome = await runRole(ctx, exec, effectiveRole, candidate, join_lines(promptText, extraHint), defaults, timeoutMs, signal);
        }
        catch (error) {
            const ms = Date.now() - startedAt;
            const verdict = classifyFailure({
                message: String((error && error.message) || error),
                timedOut: Boolean(error && error.__zuhuiTimeout),
            });
            lastVerdict = verdict;
            noteFailure(record, candidate);
            log.push({ candidate: candidate.label, kind: verdict.kind, ms, note: verdict.advice });
            if (verdict.retryable && transportRetries < maxRetries) {
                transportRetries++;
                await sleep(backoffMs(transportRetries, backoffBase), signal);
                continue;
            }
            break;
        }
        const ms = Date.now() - startedAt;
        if (!outcome.ok) {
            const verdict = classifyFailure({
                message: String(outcome.diagnostic || ''),
                stopReason: String(outcome.stopReason),
            });
            if (outcome.stopReason === 'max-tokens') {
                verdict.advice = describeStopReason('max-tokens', {
                    provider: candidate.provider, model: candidate.model,
                    maxTokens: effectiveRole.maxTokens, producedChars: outcome.raw.length,
                });
            }
            lastVerdict = verdict;
            noteFailure(record, candidate);
            log.push({ candidate: candidate.label, kind: verdict.kind, ms, note: verdict.advice });
            if (verdict.retryable && transportRetries < maxRetries) {
                transportRetries++;
                await sleep(backoffMs(transportRetries, backoffBase), signal);
                continue;
            }
            break;
        }
        const parsed = extractJson(outcome.raw);
        if (parsed !== undefined) {
            noteSuccess(record, candidate);
            if (record && typeof record === 'object') {
                if (!record.cache || typeof record.cache !== 'object')
                    record.cache = {};
                record.cache[key] = { ok: true, raw: outcome.raw, parsed, via: candidate.label, at: new Date().toISOString() };
            }
            record.stages.push({
                stage: stageName,
                round,
                role: role.id,
                roleName: role.name,
                provider: candidate.provider,
                model: candidate.model,
                via: candidate.label,
                ok: true,
                ms,
                tried: log.length + 1,
                raw: outcome.raw,
                parsed,
            });
            return { ok: true, raw: outcome.raw, data: parsed };
        }
        if (!parseRetried) {
            parseRetried = true;
            extraHint = JSON_PARSE_RETRY_HINT;
            log.push({ candidate: candidate.label, kind: 'parse', ms, note: '输出不是合法 JSON，追加约束重试一次' });
            continue;
        }
        lastVerdict = {
            retryable: false,
            kind: 'parse',
            advice: '两次输出都不是合法 JSON。',
        };
        log.push({ candidate: candidate.label, kind: 'parse', ms, note: '再次输出非法 JSON，放弃该路由' });
        break;
    }
    return failMeeting(record, { role, stageName, round, candidate, verdict: lastVerdict, log });
}
// ─────────────────────────── 提示词 ───────────────────────────
function chairPrompt(topic, peers, materials = '') {
    return join_lines('【组会 · 阶段0：会议主持澄清议题】', '议题：' + topic, '参会老师：' + peers.map((p) => p.name + '（' + p.id + '）').join('、'), materialsBlock(materials), '', '请完成：把议题改写得更清楚、指出讨论焦点（最多 5 条）、给出建议的发言顺序、指出这个议题最容易出错的地方。', '不要回答议题本身。', '', '只输出一个 JSON 对象：', '{', '  "restated": "改写后的议题",', '  "focusPoints": ["焦点1", "焦点2"],', '  "speakingOrder": ["角色id"],', '  "risks": ["容易出错的点"]', '}');
}
/** 各阶段使用同一份材料，确保主持、起草和评审看到一致的输入。 */
function materialsBlock(materials) {
    const text = typeof materials === 'string' ? materials.trim() : '';
    return text.length > 0
        ? '材料（可能不完整；缺失的部分请明说，不要编造）：\n' + text
        : '（本次没有附加材料）';
}
function answerPrompt(topic, focusPoints, materials, selfName) {
    return join_lines('【组会 · 阶段1：方案导师提交初稿】', '你是' + selfName + '（方案导师）。', '议题：' + topic, focusPoints.length > 0 ? '讨论焦点：\n- ' + focusPoints.join('\n- ') : '', materialsBlock(materials), '', '纪律要求：', '1. 独立作答，不要猜测或假设其他老师会怎么说。', '2. 明确区分「已知事实」「你的推断」「你不确定的地方」。', '3. 不要调用任何工具，不要修改任何文件。', '', '只输出一个 JSON 对象：', '{', '  "answer": "你的完整回答（Markdown）",', '  "claims": ["你的关键主张"],', '  "assumptions": ["你依赖的假设"],', '  "uncertainties": ["你不确定的地方"],', '  "confidence": "high | medium | low"', '}');
}
function reviewPrompt(topic, selfName, others, chairFocus = '', materials = '') {
    const othersText = others.map((o) => join_lines('── 被评审的方案（' + o.role.name + '，id=' + o.role.id + '）──', o.answer, Array.isArray(o.assumptions) && o.assumptions.length > 0 ? '其声明的假设：\n- ' + o.assumptions.join('\n- ') : '')).join('\n\n');
    return join_lines('【组会 · 阶段2：评审导师点评】', '你是' + selfName + '（评审导师）。议题：' + topic, chairFocus, materialsBlock(materials), '', '请对以下方案进行逐条检查，而不是替用户重新作答。', othersText, '', '纪律要求：', '1. 只提出你能**引用对方原文**的问题；每条 issue 必须填 quote，且 quote 必须是方案中真实出现的片段。', '2. 按严重度分级：high（结论可能因此错误）、medium（影响可信度或完整性）、low（表述与细节）。', '3. 不要为了显得严格而编造问题；如果你核对后认为没有实质问题，把 issues 设为空数组，并在 noIssuesReason 里写清你核对过哪些点。', '4. 不确定的地方写进 openQuestions，不要写成 issue。', '5. 只有当原方案核心方向不成立、风险不可接受或存在明显更优路径时，才在顶层的 alternative 里提交一份完整替代方案，并说明它与原方案的差异、依据和适用条件；其余时候保持 alternative 为空。', '', '只输出一个 JSON 对象：', '{', '  "targets": [', '    {', '      "target": "方案的方案导师角色id",', '      "verdict": "agree | partially_agree | disagree",', '      "issues": [', '        { "id": "本角色前缀-序号", "type": "fact|logic|methodology|feasibility|risk|omission|assumption|citation|reproducibility", "severity": "high|medium|low", "quote": "方案原文片段", "why": "为什么是问题", "fix": "建议怎么改" }', '      ],', '      "noIssuesReason": "如果 issues 为空，写在这里",', '      "openQuestions": ["你无法判断、需要外部信息的问题"]', '    }', '  ],', '  "alternative": {', '    "purpose": "为什么需要替代方案",', '    "summary": "完整替代方案（Markdown）",', '    "difference": "与原方案的关键差异",', '    "evidence": "这个更优的依据",', '    "applicability": "适用条件与代价",', '    "invitesEvaluation": true', '  }', '}');
}
function respondPrompt(topic, selfName, myAnswer, issues, alternative, chairFocus = '', materials = '', clipChars = CODE_DEFAULTS.promptClipChars) {
    const issueText = issues.map((it) => join_lines('[' + it.key + '] 来自 ' + it.fromName + '，类型=' + it.type + '，严重度=' + it.severity, '  对方引用的你的原文：' + (it.quote || '(未给出)'), '  对方的质疑：' + (it.why || ''), '  对方的建议：' + (it.fix || ''))).join('\n');
    const altText = alternative ? join_lines('── 评审导师提出的一份替代方案（来自 ' + alternative.fromName + '，请评审它，而不是直接忽略）──', '目的：' + (alternative.purpose || ''), '方案：' + (alternative.summary || ''), '与原方案的差异：' + (alternative.difference || ''), '更优依据：' + (alternative.evidence || ''), '适用条件：' + (alternative.applicability || '')) : '';
    return join_lines('【组会 · 阶段3：方案导师逐条回应并修订】', '你是' + selfName + '（方案导师）。议题：' + topic, chairFocus, materialsBlock(materials), '', '── 你上一版方案 ──', clip(myAnswer, clipChars), '', '── 针对你的质疑（必须逐条回应，不能遗漏）──', issueText.length > 0 ? issueText : '(本轮没有针对你的质疑)', altText, '', '纪律要求：', '1. 每条质疑都要给出 stance：accept（接受并修改）/ reject（不接受，必须给依据）/ needs_evidence（需要外部证据）。', '2. 不许「全都接受」：若接受，必须在修订里真的改掉；若拒绝，必须说明理由或给出反例。', '3. 如果有替代方案，必须给出 alternativeResponse 明确表态：合并进你的方案 / 采纳替代方案 / 拒绝并说明依据 / 需要更多信息。', '4. 用 patches 表达修改；只在你确实需要整体重写时才给 revisedAnswer。', '', '只输出一个 JSON 对象：', '{', '  "responses": [ { "issueKey": "质疑的方括号里的 key", "stance": "accept|reject|needs_evidence", "reason": "理由" } ],', '  "alternativeResponse": { "decision": "merge|adopt|reject|needs_more_info", "reason": "理由", "absorbed": ["你吸收进修订版的关键点"] },', '  "patches": [', '    { "anchor": "从你上一版方案里逐字复制的一段原文（必须完全一致，至少 20 字）", "replace": "替换成的新内容；留空字符串表示删除这一段" }', '  ],', '  "append": "（可选）需要新增到方案末尾的整段内容；没有就留空",', '  "changeSummary": "本次修订改了什么，1-3 句",', '  "changed": true', '}', '', '【重要】默认用 patches 表达修改：每个 anchor 必须是你上一版方案里**逐字存在**的原文片段（不要改写、不要省略、不要加省略号）。', '只有当你的改动超过全文一半、或需要整体重写时，才改用 "revisedAnswer": "修订后的完整方案" 这个字段代替 patches/append。两者不要同时给。');
}
function summaryPrompt(topic, finals, unresolved, meta, materials = '', clipChars = CODE_DEFAULTS.promptClipChars) {
    const finalsText = finals.map((f) => join_lines('── ' + f.role.name + '（' + (f.role.model || 'default') + '）的最终立场 ──', clip(f.answer, clipChars))).join('\n\n');
    const unresolvedText = unresolved.length > 0
        ? unresolved.map((u) => '- [' + u.severity + '] ' + u.fromName + ' 对 ' + u.targetName + '：' + (u.why || '') + '（对方最后态度：' + (u.stance || '未表态') + '）').join('\n')
        : '(无未解决的高严重度质疑)';
    return join_lines('【组会 · 阶段4：会议主持总结】', '议题：' + topic, materialsBlock(materials), '', finalsText, '', '── 未解决的质疑 ──', unresolvedText, '', '── 会议元信息 ──', '轮数：' + meta.rounds + '；收敛：' + (meta.converged ? '是' : '否') + '；失败项：' + (meta.errors.length > 0 ? meta.errors.join('；') : '无'), '', '纪律要求：', '1. 绝不抹平分歧：未解决的一律原样列出双方立场。', '2. 你自己有不同判断时，单独说明并给理由。', '3. 材料不足就说不足，不许编造。', '4. 面向学生，给出可执行的下一步。', '', '只输出一个 JSON 对象：', '{', '  "verdict": "一句话结论",', '  "consensus": ["双方都同意的事实或判断"],', '  "disagreements": ["仍未解决的分歧（含双方立场）"],', '  "evidence": ["关键依据"],', '  "actions": ["下一步该做什么"],', '  "questionsForUser": ["需要用户裁决的问题"],', '  "confidence": "high | medium | low",', '  "caveats": ["本次会议的局限"]', '}');
}
// ─────────────────────────── 收敛判定（设计文档第 9 章） ───────────────────────────
function answerChanged(prev, next) {
    const a = typeof prev === 'string' ? prev.replace(/\s+/g, '') : '';
    const b = typeof next === 'string' ? next.replace(/\s+/g, '') : '';
    if (a.length === 0 || b.length === 0)
        return a !== b;
    const sameHead = a.slice(0, 200) === b.slice(0, 200);
    const lenDiff = Math.abs(a.length - b.length) / Math.max(a.length, b.length);
    return !(sameHead && lenDiff < 0.05);
}
// ─────────────────────────── 会议主流程 ───────────────────────────
async function runStage(ctx, exec, stage, defaults, record, stageName, round, signal) {
    const results = new Map();
    const jobs = stage.map(async ({ role, prompt }) => {
        const outcome = await speak(ctx, exec, role, prompt, defaults, record, stageName, round, signal);
        results.set(role.id, outcome);
    });
    await Promise.all(jobs);
    return results;
}
async function runMeeting(ctx, exec, args, signal, record, cfg) {
    const defaults = cfg.defaults;
    const promptClip = nonNegIntOr(defaults.promptClipChars, CODE_DEFAULTS.promptClipChars);
    const topic = String(args.topic || '').trim();
    const materials = typeof args.materials === 'string' ? args.materials : '';
    const maxRounds = clamp(intOr(args.maxRounds, intOr(defaults.maxRounds, 2)), 1, MAX_ROUNDS_HARD);
    const { chair, peers } = pickRoles(cfg, args.peers);
    if (peers.length < 1)
        throw new Error('zuhui: 需要至少 1 位启用的 peer 角色（检查 zuhui-roles.json 或设置卡片里的角色）');
    const activeRoles = [chair].concat(peers).filter(Boolean);
    record.config = {
        maxRounds,
        subagentProvider: defaults.subagentProvider || 'spawn',
        perCallTimeoutMs: (defaults.perCallTimeoutMs === undefined ? CODE_DEFAULTS.perCallTimeoutMs : Number(defaults.perCallTimeoutMs)),
        maxRetries: (defaults.maxRetries === undefined ? CODE_DEFAULTS.maxRetries : Number(defaults.maxRetries)),
        // Same expression `execute` uses for its timer, read off the record so the
        // two can never disagree.
        deadlineMs: record.deadlineMs,
        rolesUsed: activeRoles.map((r) => r.id),
        // Frozen here on purpose: this is the answer to "did my 40000 actually take
        // effect", and it has to be the numbers this run used, not the ones the
        // settings now show.
        effectiveRoles: describeEffectiveRoles(activeRoles),
    };
    // 阶段0/1：主席与方案导师的调度方式由 chairMode 决定。
    //   separate  = 主席先跑，焦点喂给初稿（旧行为，多一次串行往返）
    //   concurrent= 两者同时发起，焦点改喂给评审/回应（默认，省一段）
    const chairMode = defaults.chairMode === 'separate' ? 'separate' : 'concurrent';
    let focusPoints = [];
    let chairRisks = [];
    let restated = topic;
    const takeChair = (out) => {
        if (!out || out.ok !== true || !out.data)
            return;
        if (typeof out.data.restated === 'string' && out.data.restated.trim().length > 0)
            restated = out.data.restated;
        if (Array.isArray(out.data.focusPoints))
            focusPoints = out.data.focusPoints.map(String);
        if (Array.isArray(out.data.risks))
            chairRisks = out.data.risks.map(String);
    };
    // 划分 producer（方案导师）与 reviewer（评审导师）——必须在构造 answerStage 之前。
    const producers = peers.filter((r) => r.roleKind !== 'reviewer');
    const reviewers = peers.filter((r) => r.roleKind === 'reviewer');
    let answerResults;
    if (chair && chairMode === 'separate') {
        takeChair(await speak(ctx, exec, chair, chairPrompt(topic, peers, materials), defaults, record, 'chair', 0, signal));
        const answerStage = producers.map((role) => ({ role, prompt: answerPrompt(restated, focusPoints, materials, role.name) }));
        answerResults = await runStage(ctx, exec, answerStage, defaults, record, 'answer', 0, signal);
    }
    else {
        const chairTask = chair ? speak(ctx, exec, chair, chairPrompt(topic, peers, materials), defaults, record, 'chair', 0, signal) : null;
        const answerStage = producers.map((role) => ({ role, prompt: answerPrompt(topic, [], materials, role.name) }));
        const answerTask = runStage(ctx, exec, answerStage, defaults, record, 'answer', 0, signal);
        const [chairOut, answers] = await Promise.all([chairTask, answerTask]);
        takeChair(chairOut);
        answerResults = answers;
    }
    // 任一角色彻底失败 ⇒ 整场中止：继续跑只会产出「缺了一角」的纪要。
    if (record.fatal)
        return { status: 'error' };
    const state = new Map();
    for (const r of producers) {
        const got = answerResults.get(r.id);
        if (got && got.ok && got.data) {
            state.set(r.id, {
                role: r,
                answer: typeof got.data.answer === 'string' ? got.data.answer : '',
                assumptions: Array.isArray(got.data.assumptions) ? got.data.assumptions.map(String) : [],
                confidence: typeof got.data.confidence === 'string' ? got.data.confidence : 'unknown',
            });
        }
    }
    if (state.size === 0) {
        record.errors.push({ role: '-', stage: 'answer', round: 0, message: '所有方案导师均未产出有效方案' });
        return { status: 'error' };
    }
    // 阶段2-3：评审→回应→修订循环。reviewers 点评所有 producers；
    // producers 逐条回应并修订，必要时评审 reviewer 提出的替代方案。
    let unresolved = [];
    // 每轮每个 reviewer 至多携带一份替代方案，key = reviewerId + ':' + round
    let alternatives = [];
    let round = 0;
    let converged = false;
    let sawNewHigh = false;
    /**
     * 确实完成过有效点评的评审导师 id。状态判定用它衡量「评审闭环」是否成立——
     * 不能拿 reviewers.length（配置了几个）来判，必须看真的跑成了几个。
     */
    const reviewedPeers = new Set();
    // 主席焦点块：每轮内容不变，循环外算一次；restated/focusPoints/chairRisks 在阶段0/1 已定值。
    const focusBlock = chairFocusBlock(restated, focusPoints, chairRisks);
    for (round = 1; round <= maxRounds; round++) {
        if (record.fatal)
            return { status: 'error' };
        if (signal.aborted) {
            record.errors.push({ role: '-', stage: 'loop', round, message: 'cancelled' });
            break;
        }
        // 2a 评审导师点评所有方案导师
        const reviewStage = [];
        for (const reviewer of reviewers) {
            const targets = [];
            for (const [pid, prod] of state) {
                targets.push({ role: prod.role, answer: prod.answer, assumptions: prod.assumptions });
            }
            if (targets.length === 0)
                continue;
            reviewStage.push({ role: reviewer, prompt: reviewPrompt(restated, reviewer.name, targets, focusBlock, materials) });
        }
        const reviewResults = await runStage(ctx, exec, reviewStage, defaults, record, 'review', round, signal);
        if (record.fatal)
            return { status: 'error' };
        // issue 归集：以「reviewerId:issue.id或序号」为稳定 key；已在 unresolved 里的只更新
        // lastSeenRound/severity，不再重复入列；否则进 fresh（携带 raisedRound/lastSeenRound/stance）。
        const fresh = [];
        alternatives = [];
        for (const reviewer of reviewers) {
            const got = reviewResults.get(reviewer.id);
            if (!got || !got.ok || !got.data)
                continue;
            reviewedPeers.add(reviewer.id);
            if (Array.isArray(got.data.targets)) {
                for (const t of got.data.targets) {
                    const targetId = String(t && t.target ? t.target : '');
                    if (!state.has(targetId))
                        continue;
                    const issues = Array.isArray(t && t.issues) ? t.issues : [];
                    for (let i = 0; i < issues.length; i++) {
                        const it = issues[i] || {};
                        const severity = ['high', 'medium', 'low'].indexOf(String(it.severity)) >= 0 ? String(it.severity) : 'medium';
                        const key = reviewer.id + ':' + (it.id ? String(it.id) : 'i' + (i + 1));
                        const existing = unresolved.find((u) => u.key === key);
                        if (existing) {
                            existing.lastSeenRound = round;
                            existing.severity = severity;
                            continue;
                        }
                        fresh.push({
                            key,
                            from: reviewer.id,
                            fromName: reviewer.name,
                            target: targetId,
                            targetName: state.get(targetId).role.name,
                            type: String(it.type || 'other'),
                            severity,
                            quote: String(it.quote || ''),
                            why: String(it.why || ''),
                            fix: String(it.fix || ''),
                            raisedRound: round,
                            lastSeenRound: round,
                            stance: undefined,
                            reason: '',
                        });
                    }
                }
            }
            // 替代方案：reviewer 判定核心方向不成立时才提交
            const alt = got.data.alternative;
            if (alt && typeof alt === 'object' && alt.summary) {
                alternatives.push({
                    key: reviewer.id + ':alt:' + round,
                    from: reviewer.id,
                    fromName: reviewer.name,
                    purpose: String(alt.purpose || ''),
                    summary: String(alt.summary || ''),
                    difference: String(alt.difference || ''),
                    evidence: String(alt.evidence || ''),
                    applicability: String(alt.applicability || ''),
                    round,
                    decision: undefined,
                    reason: '',
                });
            }
        }
        // 撤回判定：上一轮提出、本轮未再提起且 stance !== 'needs_evidence' → 从 unresolved 移除
        for (let i = unresolved.length - 1; i >= 0; i--) {
            const u = unresolved[i];
            if (u.raisedRound < round && u.lastSeenRound < round && u.stance !== 'needs_evidence')
                unresolved.splice(i, 1);
        }
        unresolved = unresolved.concat(fresh);
        // 记录本轮新增的高优先级质疑。
        sawNewHigh = fresh.some((f) => f.severity === 'high');
        // 2b 方案导师逐条回应并修订；只要有未解决质疑或存在替代方案，就要回应
        const respondStage = [];
        for (const [id, mine] of state) {
            const mineIssues = unresolved.filter((u) => u.target === id);
            if (mineIssues.length === 0 && alternatives.length === 0)
                continue;
            respondStage.push({
                role: mine.role,
                prompt: respondPrompt(topic, mine.role.name, mine.answer, mineIssues, alternatives.length > 0 ? alternatives : undefined, focusBlock, materials, promptClip),
            });
        }
        const respondResults = await runStage(ctx, exec, respondStage, defaults, record, 'respond', round, signal);
        if (record.fatal)
            return { status: 'error' };
        // 写回逐条回应和修订后的答案。
        let anyChange = false;
        for (const [id, mine] of state) {
            const got = respondResults.get(id);
            if (!got || !got.ok || !got.data)
                continue;
            const responses = Array.isArray(got.data.responses) ? got.data.responses : [];
            for (const r of responses) {
                const key = String(r && r.issueKey ? r.issueKey : '').replace(/^\[|\]$/g, '');
                const u = unresolved.find((x) => x.key === key);
                if (!u)
                    continue;
                const stance = ['accept', 'reject', 'needs_evidence'].indexOf(String(r.stance)) >= 0 ? String(r.stance) : 'reject';
                u.stance = stance;
                u.reason = String((r && r.reason) || '');
            }
            // 替代方案表态：任一位方案导师表态即记录（合并/采纳视为推动收敛）
            const altResp = got.data.alternativeResponse;
            if (altResp && typeof altResp === 'object') {
                for (const a of alternatives) {
                    if (!a.decision) {
                        a.decision = String(altResp.decision || 'needs_more_info');
                        a.reason = String(altResp.reason || '');
                    }
                }
            }
            const prevAnswer = state.get(id)?.answer || '';
            const revised = revisedFrom(prevAnswer, got.data);
            if (revised.applied === 0 && revised.mode === 'patch' && revised.skipped.length > 0) {
                record.errors.push({
                    role: id, stage: 'respond', round,
                    message: '修订补丁全部未命中锚点（' + revised.skipped.length + ' 条），已保留上一版方案：' + revised.skipped[0].anchor.slice(0, 40),
                });
            }
            if (Number.isInteger(record.rounds)) {
                // 记录补丁报告，便于事后核对"它到底改了什么"
                const lastStage = record.stages[record.stages.length - 1];
                if (lastStage && lastStage.stage === 'respond' && lastStage.role === id) {
                    lastStage.patchReport = { applied: revised.applied, skipped: revised.skipped.length, mode: revised.mode };
                }
            }
            const revisedText = revised.text.trim();
            if (revisedText.length > 0) {
                if (answerChanged(mine.answer, revisedText))
                    anyChange = true;
                mine.answer = revisedText;
            }
        }
        // 接受即视为解决；reject/needs_evidence 留在集合里等下一轮复核
        unresolved = unresolved.filter((u) => u.stance !== 'accept');
        // 早停：本轮结束后若没有任何 high 级未解决项，就没有必要再跑下一轮。
        // 注意 unresolved 的条目形状是 { severity, fromName, targetName, why, stance }。
        const openHigh = (unresolved || []).filter((u) => u && u.severity === 'high' && u.stance !== 'accept');
        if (openHigh.length === 0 && round >= 1) {
            converged = true;
            break;
        }
        // 收敛判定：本轮没有新 high 且没有剩余 high 级质疑 → 收敛
        const highLeft = unresolved.filter((u) => u.severity === 'high');
        if (!sawNewHigh && highLeft.length === 0) {
            converged = true;
            break;
        }
        // 停滞检测：本轮所有方案都没有实质变化 → 记一条说明并提前结束（未收敛）
        if (!anyChange) {
            record.errors.push({ role: '-', stage: 'loop', round, message: '方案导师没有实质修订（停滞），判定为未收敛' });
            break;
        }
    }
    // 未解决的质疑与运行错误分开记录。
    record.rounds = round;
    record.converged = converged;
    record.unresolvedIssues = unresolved.map((u) => ({
        key: u.key, severity: u.severity, from: u.from, fromName: u.fromName, target: u.target, targetName: u.targetName,
        type: u.type, quote: u.quote, why: u.why, fix: u.fix, stance: u.stance || 'unanswered', reason: u.reason || '',
    }));
    record.alternatives = alternatives.map((a) => ({
        from: a.from, fromName: a.fromName, purpose: a.purpose, summary: a.summary, difference: a.difference,
        evidence: a.evidence, applicability: a.applicability, decision: a.decision || 'unanswered', reason: a.reason || '',
    }));
    // 阶段4：总结（由会议主持 chair 承担；无 chair 时退回第一位方案导师，保证总有总结者）
    const summarizer = chair || producers[0];
    record.stages.push({ stage: 'summary-start', round, role: summarizer.id, ok: true });
    const finals = Array.from(state.values()).map((s) => ({ role: s.role, answer: s.answer }));
    const summaryOut = await speak(ctx, exec, summarizer, summaryPrompt(topic, finals, record.unresolvedIssues, { rounds: round, converged, errors: record.errors.map((e) => e.message) }, materials, promptClip), defaults, record, 'summary', round, signal);
    if (record.fatal)
        return { status: 'error' };
    const final = summaryOut.ok && summaryOut.data ? summaryOut.data : {};
    record.final = final;
    // 评审已收敛时，总结阶段仍须成功才能报告共识。
    const summaryOk = Boolean(summaryOut.ok && summaryOut.data && typeof summaryOut.data === 'object');
    if (!summaryOk) {
        record.errors.push({
            role: summarizer.id, stage: 'summary', round,
            message: '总结阶段没有产出有效结论（缺少 VERDICT/共识/行动清单）；评审循环'
                + (converged ? '已收敛' : '未收敛')
                + '，但本场不视为共识，状态记为 degraded',
        });
    }
    // 至少一位方案导师产出方案且一位评审导师完成点评，才有完整的评审结果。
    const participated = state.size;
    let status = 'disagreement';
    if (!summaryOk) {
        status = 'degraded';
    }
    else if (reviewedPeers.size === 0) {
        status = 'degraded';
        record.errors.push({
            role: '-', stage: 'meeting', round,
            message: reviewers.length === 0
                ? '没有启用的评审导师，评审闭环未完成：结果标记为 degraded，不视为共识'
                : '最终 ' + participated + ' 位方案导师产出有效方案、' + reviewedPeers.size + ' 位评审导师完成有效点评，评审闭环未完成：结果标记为 degraded，不视为共识',
        });
    }
    else if (converged) {
        status = 'consensus';
    }
    return { status, rounds: round, final, converged };
}
function listOrNone(value) {
    if (!Array.isArray(value) || value.length === 0)
        return '(无)';
    return value.map((v) => '- ' + String(v)).join('\n');
}
const STAGE_LABELS = {
    chair: '主席澄清议题',
    answer: '方案导师初稿',
    review: '评审导师点评',
    respond: '方案导师逐条回应',
    summary: '会议总结',
};
/** 截断一段文本；limit <= 0 表示不截断。 */
function truncChars(text, limit) {
    if (limit > 0 && text.length > limit)
        return text.slice(0, limit) + '…';
    return text;
}
/**
 * 把某个阶段的 parsed 结果压成"人看的"几条要点，用于纪要。
 *
 * 纯函数、导出以便测试。对缺字段、类型不符、空数组保持宽容（取不到就跳过）。
 */
export function summarizeStage(stageName, parsed) {
    if (!parsed || typeof parsed !== 'object')
        return [];
    const lines = [];
    const nonempty = (v) => typeof v === 'string' && v.length > 0;
    switch (stageName) {
        case 'chair':
            if (nonempty(parsed.restated))
                lines.push('改写议题：' + parsed.restated);
            if (Array.isArray(parsed.focusPoints) && parsed.focusPoints.length > 0)
                lines.push('焦点：' + parsed.focusPoints.map(String).join('；'));
            if (Array.isArray(parsed.speakingOrder) && parsed.speakingOrder.length > 0)
                lines.push('发言顺序：' + parsed.speakingOrder.map(String).join(' → '));
            if (Array.isArray(parsed.risks) && parsed.risks.length > 0)
                lines.push('风险：' + parsed.risks.map(String).join('；'));
            break;
        case 'answer':
            if (nonempty(parsed.answer))
                lines.push('核心回答：' + parsed.answer);
            if (Array.isArray(parsed.assumptions) && parsed.assumptions.length > 0)
                lines.push('关键依据：' + parsed.assumptions.map(String).join('；'));
            if (nonempty(parsed.confidence))
                lines.push('置信度：' + parsed.confidence);
            break;
        case 'review':
            if (Array.isArray(parsed.targets)) {
                for (const t of parsed.targets) {
                    if (!t || typeof t !== 'object')
                        continue;
                    const targetName = typeof t.target === 'string' ? t.target : '';
                    if (!Array.isArray(t.issues))
                        continue;
                    for (const issue of t.issues) {
                        if (!issue || typeof issue !== 'object')
                            continue;
                        const sev = issue.severity === 'high' ? '严重' : issue.severity === 'medium' ? '中等' : issue.severity === 'low' ? '轻微' : '';
                        const type = typeof issue.type === 'string' ? issue.type : '';
                        const quote = typeof issue.quote === 'string' ? issue.quote : '';
                        const fix = typeof issue.fix === 'string' ? issue.fix : '';
                        const parts = [sev, type].filter(Boolean).join('｜');
                        const head = '⚠️ ' + parts + (targetName ? '｜对应 ' + targetName : '');
                        lines.push(head + (quote ? '：' + truncChars(quote, 40) : '') + (fix ? ' → ' + truncChars(fix, 60) : ''));
                    }
                }
            }
            break;
        case 'respond':
            if (Array.isArray(parsed.responses)) {
                for (const r of parsed.responses) {
                    if (!r || typeof r !== 'object')
                        continue;
                    const stance = r.stance;
                    const icon = stance === 'accept' ? '✅' : stance === 'reject' ? '❌' : stance === 'needs_evidence' ? '🔍' : '';
                    const label = stance === 'accept' ? '接受' : stance === 'reject' ? '不接受' : stance === 'needs_evidence' ? '需证据' : String(stance ?? '');
                    const reason = typeof r.reason === 'string' ? r.reason : '';
                    lines.push(icon + ' ' + String(r.issueKey ?? '') + ' → ' + label + (reason ? '：' + truncChars(reason, 60) : ''));
                }
            }
            if (nonempty(parsed.revisedAnswer))
                lines.push('修订后方案：' + truncChars(parsed.revisedAnswer, 200));
            if (nonempty(parsed.alternativeResponse))
                lines.push('对替代方案的表态：' + truncChars(parsed.alternativeResponse, 200));
            break;
        case 'summary':
            if (nonempty(parsed.verdict))
                lines.push('结论：' + parsed.verdict);
            if (Array.isArray(parsed.consensus) && parsed.consensus.length > 0)
                lines.push('共识：' + parsed.consensus.map(String).join('；'));
            if (Array.isArray(parsed.disagreements) && parsed.disagreements.length > 0)
                lines.push('分歧：' + parsed.disagreements.map(String).join('；'));
            if (Array.isArray(parsed.actions) && parsed.actions.length > 0)
                lines.push('待办：' + parsed.actions.map(String).join('；'));
            if (Array.isArray(parsed.questionsForUser) && parsed.questionsForUser.length > 0)
                lines.push('待裁决：' + parsed.questionsForUser.map(String).join('；'));
            break;
    }
    return lines;
}
/** 渲染"辩论时间线"各小节（渲染纪要与会话内实时记录共用）。 */
function timelineSections(record, transcriptLimit) {
    const bits = [];
    bits.push('## 辩论时间线');
    if (!Array.isArray(record.stages) || record.stages.length === 0) {
        bits.push('（无阶段记录）');
        bits.push('');
        return bits;
    }
    for (const s of record.stages) {
        if (s.stage === 'summary-start')
            continue; // 占位条目：无 raw、无 ms，直接跳过
        const stageName = String(s.stage || '-');
        const label = STAGE_LABELS[stageName] || stageName;
        const roleName = s.roleName || s.role || '-';
        const roundTag = '#' + (s.round === 0 ? '0' : s.round);
        const modelTag = s.provider || s.model ? '（' + [s.provider, s.model].filter(Boolean).join('/') + '）' : '';
        const failed = s.ok !== true;
        const cached = !failed && s.cached === true;
        const marker = failed ? '⏱️' : (cached ? '💾' : '✅');
        const tookTag = cached ? '· 缓存命中' : (Number.isFinite(s.ms) ? '· ' + (s.ms / 1000).toFixed(1) + 's' : '');
        bits.push('### ' + marker + ' ' + roundTag + ' ' + label + (failed ? '（**被中断**）' : '') + ' · ' + roleName + modelTag + ' ' + tookTag);
        const points = summarizeStage(stageName, s.parsed);
        if (points.length > 0) {
            for (const p of points)
                bits.push('- ' + p);
        }
        if (failed) {
            bits.push('- （本阶段失败，原因见「异常」）');
        }
        if (s.raw && typeof s.raw === 'string') {
            bits.push('');
            bits.push(truncChars(s.raw, transcriptLimit));
        }
        bits.push('');
    }
    return bits;
}
export function renderMarkdown(record, result, transcriptLimit = CODE_DEFAULTS.transcriptLimit) {
    const bits = [];
    bits.push('# 组会记录：' + record.topic);
    bits.push('');
    const st = result.status || record.status || 'unknown';
    const stText = st === 'consensus' ? '达成共识'
        : st === 'disagreement' ? '存在分歧（需你裁决）'
            : st === 'degraded' ? '参会有缺口（不可视为共识）'
                : st === 'error' ? '未产出结论'
                    : st;
    bits.push('- 状态：' + stText + '（' + st + '）');
    bits.push('- 轮数：' + record.rounds);
    const noVerdict = !(record && record.final && typeof record.final.verdict === 'string' && record.final.verdict.trim().length > 0);
    bits.push('- 收敛：' + (record.converged
        ? (noVerdict ? '是（评审循环已收敛；但主持未产出总结，本场不视为共识）' : '是')
        : '否'));
    bits.push('- 议题 ID：' + record.meetingId);
    bits.push('- 开始：' + record.startedAt + '；结束：' + (record.finishedAt || '(进行中)'));
    bits.push('');
    if (record.config && record.config.rolesUsed) {
        bits.push('## 参会角色');
        bits.push(listOrNone(record.config.rolesUsed));
        bits.push('');
    }
    // Where each role's model and output budget are stated. Kept in the minutes
    // because the usual cause of a truncated/token-limited meeting is a setting
    // that never reached the run (the plugin reads its config at mount time), and
    // without this line the only way to tell was to dig through session logs.
    if (record.config && Array.isArray(record.config.effectiveRoles) && record.config.effectiveRoles.length > 0) {
        bits.push('## 运行时配置（本场实际使用）');
        bits.push('改完设置需要重启/重挂载才会变；这里显示的是**本场真正生效**的值。');
        if (Number.isSafeInteger(record.config.deadlineMs)) {
            bits.push('- 整场截止 `deadlineMs`：' + record.config.deadlineMs + ' ms（' + (record.config.deadlineMs / 60000).toFixed(1) + ' 分钟，各阶段共用）');
        }
        if (Number.isInteger(record.config.perCallTimeoutMs)) {
            bits.push('- 单次超时 `perCallTimeoutMs`：' + record.config.perCallTimeoutMs + ' ms（超时只掐这一段并重试）');
        }
        bits.push('- 最大轮数 `maxRounds`：' + record.config.maxRounds);
        for (const role of record.config.effectiveRoles)
            bits.push('- ' + formatEffectiveRole(role));
        bits.push('');
    }
    const final = record.final;
    if (final && typeof final === 'object') {
        if (final.verdict) {
            bits.push('## 会议主持结论');
            bits.push(String(final.verdict));
            bits.push('');
        }
        if (Array.isArray(final.consensus) && final.consensus.length > 0) {
            bits.push('## 共识项');
            bits.push(listOrNone(final.consensus));
            bits.push('');
        }
        if (Array.isArray(final.disagreements) && final.disagreements.length > 0) {
            bits.push('## 分歧项');
            bits.push(listOrNone(final.disagreements));
            bits.push('');
        }
        if (Array.isArray(final.actions) && final.actions.length > 0) {
            bits.push('## 待办清单');
            bits.push(listOrNone(final.actions));
            bits.push('');
        }
        if (Array.isArray(final.questionsForUser) && final.questionsForUser.length > 0) {
            bits.push('## 需要你裁决');
            bits.push(listOrNone(final.questionsForUser));
            bits.push('');
        }
    }
    bits.push(...timelineSections(record, transcriptLimit));
    if (Array.isArray(record.errors) && record.errors.length > 0) {
        bits.push('## 异常');
        for (const e of record.errors) {
            bits.push('- [' + e.stage + '#' + e.round + '] ' + e.message);
        }
        bits.push('');
    }
    bits.push('> 完整逐轮记录：' + (record.recordPath || '(未落盘)'));
    return bits.join('\n');
}
/** 解析会议记录目录：相对路径按当前会话 cwd 展开（落盘与实时记录共用）。 */
function recordDir(exec, outputDir) {
    const cwd = exec && exec.agent && exec.agent.session && exec.agent.session.header && exec.agent.session.header.cwd
        ? exec.agent.session.header.cwd
        : process.cwd();
    return resolve(cwd, outputDir);
}
async function executeMeeting(ctx, exec, args) {
    if (!String(args?.topic || '').trim())
        throw new Error('zuhui: topic 不能为空');
    const resume = args.__resumeRecord;
    const wait = args && args.wait === false ? false : true;
    const cfg = await loadConfig(ctx);
    const pathExec = stableExec(exec);
    const directory = recordDir(pathExec, cfg.defaults.outputDir || CODE_DEFAULTS.outputDir);
    const meetings = MEETINGS.get(directory) ?? new Map();
    const now = new Date();
    const meetingId = resume?.meetingId ?? (now.toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8));
    // Check the lock before allocating a timer or registering a handle. A forced
    // parallel meeting may use another ID, but two writers must never share one.
    const previous = meetings.get(meetingId);
    if (previous && !previous.done)
        throw new Error('zuhui: 会议仍在运行，不能重复续跑：' + meetingId);
    const running = Array.from(meetings.values()).find(item => !item.done);
    if (running && args.force !== true) {
        throw new Error('zuhui: 该工作目录已有一场会议在运行（meetingId=' + running.meetingId + '）。'
            + '等它结束、或用 zuhui_status 看它的进度、或传 force:true 强制并行。');
    }
    const controller = new AbortController();
    let timedOut = false;
    const deadlineMs = intOr(cfg.defaults.deadlineMs, CODE_DEFAULTS.deadlineMs);
    const signals = [controller.signal];
    // 后台模式（wait:false）绝不能继承 exec.signal：那一轮对话结束时宿主会 abort 它，
    // 会把还在跑的会议直接杀掉。此时只保留本会议自己的 deadline 计时器。
    if (wait && exec && exec.signal)
        signals.push(exec.signal);
    let signal = controller.signal;
    try {
        if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function')
            signal = AbortSignal.any(signals);
    }
    catch { /* 回退到仅超时信号 */ }
    const record = {
        schema: 'zuhui.meeting/1',
        meetingId,
        startedAt: now.toISOString(),
        finishedAt: '',
        topic: String(args.topic || ''),
        materialsHash: createHash('sha256').update(String(args.materials || '')).digest('hex').slice(0, 16),
        config: {},
        deadlineMs,
        stages: [],
        rounds: 0,
        converged: false,
        unresolvedIssues: [],
        final: undefined,
        errors: [],
        breaker: {},
        cache: resume && resume.cache && typeof resume.cache === 'object' ? resume.cache : {},
        cacheHits: 0,
        args: {
            materials: String(args.materials || ''),
            maxRounds: args.maxRounds,
            peers: Array.isArray(args.peers) ? args.peers : undefined,
        },
        resumedFrom: resume ? { meetingId: resume.meetingId, finishedAt: resume.finishedAt, stages: Array.isArray(resume.stages) ? resume.stages.length : 0 } : undefined,
        recordPath: '',
    };
    // 让 failMeeting 能掐断同阶段的并发调用：它是 record 上唯一的一个副作用开关。
    record.abort = () => { try {
        controller.abort();
    }
    catch { /* 已 abort */ } };
    const handle = {
        meetingId: record.meetingId,
        startedAt: Date.now(),
        finishedAt: 0,
        done: false,
        status: 'running',
        record,
    };
    if (previous?.expiry)
        clearTimeout(previous.expiry);
    meetings.set(meetingId, handle);
    MEETINGS.set(directory, meetings);
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, deadlineMs);
    const work = (async () => {
        try {
            const result = await runMeeting(ctx, pathExec, args, signal, record, cfg);
            record.finishedAt = new Date().toISOString();
            record.status = handle.status = result.status;
            if (timedOut)
                record.errors.push({ role: '-', stage: 'meeting', round: record.rounds, message: '超过 deadlineMs=' + deadlineMs + '，返回阶段性结果' });
            const outputDir = cfg.defaults.outputDir || CODE_DEFAULTS.outputDir;
            try {
                record.recordPath = await persistRecord(pathExec, outputDir, record);
            }
            catch (error) {
                record.errors.push({ role: '-', stage: 'persist', round: record.rounds, message: '落盘失败：' + String((error && error.message) || error) });
            }
            const transcriptLimit = nonNegIntOr(cfg.defaults.transcriptLimit, CODE_DEFAULTS.transcriptLimit);
            const fullMarkdown = failureStatusBlock(record) + renderMarkdown(record, result, transcriptLimit);
            const summaryMarkdown = fullMarkdown.length > RETURN_MARKDOWN_LIMIT
                ? fullMarkdown.slice(0, RETURN_MARKDOWN_LIMIT)
                    + '\n\n> （纪要已截断至 ' + RETURN_MARKDOWN_LIMIT + ' 字符；完整内容见 ' + (record.recordPath || '.zuhui/meetings/') + ' 与同名 .live.md）'
                : fullMarkdown;
            const errors = record.errors.map((e) => e.role + ' @ ' + e.stage + '#' + e.round + '：' + e.message);
            return {
                status: result.status,
                rounds: record.rounds,
                summaryMarkdown,
                recordPath: record.recordPath || '',
                rolesUsed: record.config.rolesUsed || [],
                unresolvedIssues: (record.unresolvedIssues || []).length,
                errors,
                questionsForUser: Array.isArray(record.final && record.final.questionsForUser) ? record.final.questionsForUser.map(String) : [],
                resumedFrom: record.resumedFrom || null,
                cacheHits: Number(record.cacheHits) || 0,
                meetingId: record.meetingId,
            };
        }
        catch (error) {
            record.status = handle.status = 'error';
            handle.error = error instanceof Error ? error.message : String(error);
            record.finishedAt = new Date().toISOString();
            record.errors.push({ role: '-', stage: 'meeting', round: record.rounds, message: handle.error });
            record.error = handle.error;
            try {
                record.recordPath = await persistRecord(pathExec, cfg.defaults.outputDir || CODE_DEFAULTS.outputDir, record);
            }
            catch (err) {
                record.errors.push({ role: '-', stage: 'persist', round: record.rounds, message: String(err) });
            }
            throw error;
        }
        finally {
            clearTimeout(timer);
            delete record.abort;
            try {
                await writeLiveTranscript(pathExec, cfg.defaults, record);
            }
            finally {
                handle.done = true;
                handle.finishedAt = Date.now();
                // An older expiry must never remove a resumed meeting with the same ID.
                handle.expiry = setTimeout(() => {
                    if (meetings.get(meetingId) === handle)
                        meetings.delete(meetingId);
                    if (!meetings.size && MEETINGS.get(directory) === meetings)
                        MEETINGS.delete(directory);
                }, 10 * 60_000);
                handle.expiry.unref();
            }
        }
    })();
    if (wait)
        return await work;
    // The shared catch above has already exposed the failure through zuhui_status.
    void work.catch(() => { });
    return {
        status: 'running',
        rounds: 0,
        summaryMarkdown: '',
        recordPath: '',
        rolesUsed: record.config.rolesUsed || [],
        unresolvedIssues: 0,
        errors: [],
        questionsForUser: [],
        resumedFrom: record.resumedFrom || null,
        cacheHits: 0,
        meetingId: record.meetingId,
    };
}
// The chair and reviewers can finish together. Queue writes per file and
// replace it atomically so status and resume never read a partial checkpoint.
const pendingWrites = new Map();
async function writeSnapshot(file, text) {
    const previous = pendingWrites.get(file) ?? Promise.resolve();
    const write = previous.catch(() => { }).then(async () => {
        const temporary = file + '.' + randomUUID() + '.tmp';
        try {
            await writeFile(temporary, text, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
            await rename(temporary, file);
        }
        catch (err) {
            await unlink(temporary).catch(() => { });
            throw err;
        }
    });
    pendingWrites.set(file, write);
    try {
        await write;
    }
    finally {
        if (pendingWrites.get(file) === write)
            pendingWrites.delete(file);
    }
}
async function persistRecord(exec, outputDir, record) {
    const dir = recordDir(exec, outputDir);
    await mkdir(dir, { recursive: true });
    const file = join(dir, record.meetingId + '.json');
    await writeSnapshot(file, JSON.stringify(record, null, 2));
    return file;
}
// Key by output directory to keep status queries within the current workspace.
// Completed handles expire after ten minutes. Older queries read the saved JSON.
const MEETINGS = new Map();
/**
 * 把 exec 收缩成会议要长期持有的那一份。
 *
 * 只读字段（cwd）可以抠出来固定；agent 必须**原样保留引用**——宿主派子 agent 时用
 * `agents.get(parent.id) === parent` 校验身份，换成替身会让每次派单都抛
 * "subagent creation requires the exact live parent agent"（0.2.2 起的行为）。
 */
export function stableExec(exec) {
    const agent = exec && exec.agent && typeof exec.agent === 'object' ? exec.agent : null;
    if (agent)
        return { agent };
    return { agent: { session: { header: { cwd: process.cwd() } } } };
}
/**
 * 把会议记录压成"一行一段"的时间线，供 zuhui_status 增量返回。
 *
 * 纯函数、导出以便测试。它是无状态的：任何时候从 record.stages 重算，
 * 所以插件重载、进程切换都不影响（旧条目照常出现在同一边界上）。
 */
export function timelineLines(record) {
    const out = [];
    const stages = Array.isArray(record && record.stages) ? record.stages : [];
    for (const s of stages) {
        if (!s || s.stage === 'summary-start')
            continue;
        const stageName = String(s.stage || '-');
        const label = STAGE_LABELS[stageName] || stageName;
        const ok = s.ok === true;
        const cached = ok && s.cached === true;
        const mark = ok ? (cached ? '💾' : '✅') : '⏱️';
        const took = cached ? '（缓存命中）' : (Number.isFinite(s.ms) ? (Number(s.ms) / 1000).toFixed(1) + 's' : '-');
        out.push(mark + ' 第' + String(s.round ?? 0) + '轮 ' + label + ' · ' + String(s.roleName || s.role || '-') + ' · ' + took);
        const points = summarizeStage(stageName, s.parsed).slice(0, 3);
        for (const p of points)
            out.push('    - ' + p);
    }
    return out;
}
/**
 * 覆盖写一份"实时会议记录"，每个阶段开始/结束各写一次。
 *
 * 路径复用 {@link persistRecord} 的解析逻辑：`<outputDir>/<meetingId>.live.md`，
 * `outputDir` 取 `defaults.outputDir || CODE_DEFAULTS.outputDir`，相对 cwd 解析。
 * 写文件失败绝不能影响会议：调用方负责 `try/catch` 并按 persist 的方式记
 * `record.errors`，本函数只保证不抛（内部已全量 try/catch）。
 */
async function writeLiveTranscript(exec, defaults, record, running) {
    try {
        const outputDir = defaults.outputDir || CODE_DEFAULTS.outputDir;
        const dir = recordDir(exec, outputDir);
        await mkdir(dir, { recursive: true });
        const file = join(dir, record.meetingId + '.live.md');
        record.livePath = file;
        const bits = [];
        bits.push('# 实时会议记录：' + record.topic);
        bits.push('');
        bits.push('- 议题 ID：' + record.meetingId);
        bits.push('- 开始：' + record.startedAt);
        bits.push('');
        if (running && typeof running === 'object') {
            const seconds = Math.max(0, Math.floor((Date.now() - running.startedAt) / 1000));
            bits.push('⏳ 进行中：阶段「' + running.stage + '」· ' + running.roleId + '（已运行 ' + seconds + ' 秒）');
        }
        else {
            bits.push(record.finishedAt ? (record.status === 'error' ? '❌ 会议失败' : '✅ 已结束') : '⏳ 会议进行中');
        }
        bits.push('');
        if (Array.isArray(record.stages) && record.stages.length > 0) {
            const total = Array.isArray(record.config && record.config.plannedStages) ? record.config.plannedStages : undefined;
            const doneCount = record.stages.filter((s) => s && s.ok === true && s.stage !== 'summary-start').length;
            bits.push('- 进度：已完成 ' + doneCount + ' 段' + (total ? ' / 计划 ' + total : '') + (record.cacheHits ? '（其中缓存命中 ' + record.cacheHits + '）' : ''));
            bits.push('');
        }
        bits.push('## 运行时配置');
        if (Number.isSafeInteger(record.deadlineMs)) {
            bits.push('- 整场截止 `deadlineMs`：' + record.deadlineMs + ' ms（' + (record.deadlineMs / 60000).toFixed(1) + ' 分钟，各阶段共用）');
        }
        if (record.config && Number.isInteger(record.config.perCallTimeoutMs)) {
            bits.push('- 单次超时 `perCallTimeoutMs`：' + record.config.perCallTimeoutMs + ' ms（超时只掐这一段并重试）');
        }
        if (Number.isInteger(record.config?.maxRounds))
            bits.push('- 最大轮数 `maxRounds`：' + record.config.maxRounds);
        if (record.config && Array.isArray(record.config.effectiveRoles) && record.config.effectiveRoles.length > 0) {
            for (const role of record.config.effectiveRoles)
                bits.push('- ' + formatEffectiveRole(role));
        }
        bits.push('');
        const limit = Number.isSafeInteger(defaults.transcriptLimit) && defaults.transcriptLimit > 0 ? defaults.transcriptLimit : 0;
        bits.push(...timelineSections(record, limit));
        if (Array.isArray(record.errors) && record.errors.length > 0) {
            bits.push('## 异常');
            for (const e of record.errors) {
                bits.push('- [' + e.stage + '#' + e.round + '] ' + (typeof e.message === 'string' ? e.message : String(e.message ?? '')));
            }
            bits.push('');
        }
        await writeSnapshot(file, bits.join('\n'));
    }
    catch (error) {
        record.errors.push({ role: '-', stage: 'live', round: record.rounds, message: '实时记录落盘失败：' + String((error && error.message) || error) });
    }
}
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
export function recordStatus(record) {
    const verdict = record && record.final && typeof record.final.verdict === 'string' ? record.final.verdict.trim() : '';
    if (verdict.length === 0)
        return 'degraded';
    return record.converged === true ? 'consensus' : 'disagreement';
}
export function failureStatusBlock(record) {
    const fatal = record && typeof record.fatal === 'object' && record.fatal !== null ? record.fatal : undefined;
    if (fatal) {
        const lines = [''];
        lines.push('🛑 **本场已中止**（不会产出共识）：');
        lines.push('  - 出事角色：' + String(fatal.roleName || fatal.role) + '（' + String(fatal.role || '-') + '）');
        lines.push('  - 阶段轮次：' + String(fatal.stage || '-') + '#' + String(fatal.round === 0 ? 0 : fatal.round));
        const route = fatal.provider || fatal.model ? String(fatal.provider || '继承') + '/' + String(fatal.model || '继承') : '继承父 agent 的路由';
        lines.push('  - 使用路由：' + route);
        lines.push('  - 使用 preset：' + (fatal.agentPreset ? String(fatal.agentPreset) : '继承父 agent（未指定）'));
        lines.push('  - 原因类型：' + String(fatal.kind || 'unknown'));
        if (fatal.message)
            lines.push('  - 原因：' + String(fatal.message));
        const hint = fatalFixHint(String(fatal.kind || ''), String(fatal.agentPreset || ''));
        if (hint)
            lines.push('  - 怎么修：' + hint);
        lines.push('  - 已中止的原因：宁可开不成，也不要用同一个模型凑出一份看着像共识的纪要。');
        lines.push('  实时记录：' + (record.livePath || (record.recordPath ? record.recordPath.replace(/\.json$/, '.live.md') : '(未生成)')));
        lines.push('');
        return lines.join('\n');
    }
    const failed = (record.stages || []).filter((s) => s && s.ok !== true && s.stage && s.stage !== 'meeting');
    if (failed.length === 0 && !(record.errors || []).some((e) => e.stage && e.stage !== 'meeting' && e.stage !== 'persist' && e.stage !== 'live')) {
        return '';
    }
    const lines = [];
    lines.push('');
    lines.push('⚠️ **本场有角色未完成**：');
    const flat = [];
    for (const s of failed) {
        const err = (record.errors || []).find((e) => e.role === s.role && e.stage === s.stage && e.round === s.round);
        const tag = s.role + ' @' + s.stage + '#' + (s.round === 0 ? '0' : s.round);
        flat.push(err && typeof err.message === 'string' && err.message.length > 0 ? tag + '：' + err.message : tag + '：' + (s.stopReason || '失败'));
    }
    for (const f of flat)
        lines.push('  - ' + f);
    const firstAdvice = (record.errors || [])
        .flatMap((e) => (Array.isArray(e.attempts) ? e.attempts : []))
        .map((a) => (typeof a.note === 'string' ? a.note : ''))
        .find((n) => n.length > 0);
    if (firstAdvice)
        lines.push('  建议：' + firstAdvice);
    lines.push('  实时记录：' + (record.livePath || (record.recordPath ? record.recordPath.replace(/\.json$/, '.live.md') : '(未生成)')));
    lines.push('');
    return lines.join('\n');
}
// ─────────────────────────── 工具注册 ───────────────────────────
export function apply(ctx, applyConfig) {
    // Stash the apply-time row config for `loadConfig`'s fallback (production
    // reads the live `ctx.fiber?.config`; the plain-object test stubs have no
    // fiber, so this closure value is the fallback there).
    try {
        if (applyConfig && typeof applyConfig === 'object')
            ctx.__applyConfig = applyConfig;
    }
    catch { /* ignore */ }
    // A live fiber exposes the same row config; keep it as the freshest source
    // without requiring the tool body to re-read via `ctx.fiber` every call.
    ctx.tools.register({
        name: 'zuhui',
        description: [
            '用户以 /zuhui 开头并给出议题时，把命令后的原文作为 topic，不要改写。',
            '如果 /zuhui 后没有实质内容（空白或仅有标点），先询问议题，不要调用工具或沿用之前的对话。',
            '仅提到命令名称、引用说明或询问用法时，不要发起会议。',
            '例如用户输入「/zuhui 评审这个实验设计」→ 议题 = "评审这个实验设计"。',
            '',
            '除斜杠命令外，本工具也用于科研场景：方案导师先产出方案，评审导师逐条点评（必要时提出替代方案），方案导师逐条回应并修订，多轮往返后由会议主持汇总。',
            '触发判断：用户明确要求「组会 / 多模型评审 / 让 A 和 B 互相评审」或给出 /zuhui 前缀时再调用；普通闲聊、简单问答不调用。',
            '适用：科研全过程——实验设计评审、方法学质疑、结论可信度核查、论文论证与写作、代码/数据分析方案评审。',
            '不适用：简单事实查询、纯翻译、单步代码修改（直接做即可，不要开会）。',
            '如实报告共识、分歧、降级或失败。降级和失败时不能声称达成共识。',
            '耗时较长（默认 30 分钟上限），调用前先用一句话告诉用户「正在组织会」。',
        ].join('\n'),
        parameters: {
            type: 'object',
            properties: {
                topic: { type: 'string', description: '本次组会的议题，尽量具体（例如：评审这个实验设计 / 核实这个结论 / 评审这段论文论证）' },
                materials: { type: 'string', description: '可选：需要讨论的材料原文（数据说明、代码、论文段落、文献摘要）。缺失的部分不会被编造。' },
                maxRounds: { type: 'number', description: '可选：交叉评审轮数上限，1-4，默认取配置（通常 2）' },
                peers: { type: 'array', items: { type: 'string' }, description: '可选：只邀请指定 id 的导师参会' },
                wait: { type: 'boolean', description: '默认 true：阻塞到会议结束并返回完整纪要。传 false 时立即返回 meetingId，会议在后台继续跑，用 zuhui_status 查看进度。' },
                force: { type: 'boolean', description: '默认 false。同一工作目录已有一场会议在跑时，传 true 可强制并行（一般不建议：会更慢、更容易超时）。' },
            },
            required: ['topic'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    status: { type: 'string', enum: ['running', 'consensus', 'disagreement', 'degraded', 'error'], description: '会议状态：running=后台进行中；consensus=达成共识；disagreement=存在分歧，需用户裁决；degraded=参会有缺口，不视为共识；error=未产出结论' },
                    rounds: { type: 'number' },
                    summaryMarkdown: { type: 'string' },
                    recordPath: { type: 'string' },
                    meetingId: { type: 'string' },
                    rolesUsed: { type: 'array', items: { type: 'string' } },
                    unresolvedIssues: { type: 'number' },
                    errors: { type: 'array', items: { type: 'string' } },
                    questionsForUser: { type: 'array', items: { type: 'string' } },
                    // 宿主 0.2.2 起 type 只接受单串：可空对象用 oneOf 表达。
                    resumedFrom: { oneOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }] },
                    cacheHits: { type: 'number' },
                },
                required: ['status', 'rounds', 'summaryMarkdown', 'recordPath', 'meetingId', 'rolesUsed', 'unresolvedIssues', 'errors', 'questionsForUser', 'resumedFrom', 'cacheHits'],
            },
            render: (_args, value) => [{
                    type: 'text',
                    text: String(value && value.summaryMarkdown || '').length > 0
                        ? value.summaryMarkdown
                        : ('会议 ' + String(value && value.meetingId || '') + ' 已在后台启动。用 zuhui_status（meetingId=' + String(value && value.meetingId || '') + '）查看进度，或稍后再问一次。'),
                }],
        },
        async execute(args, exec) {
            const { topic, materials, maxRounds, peers, wait, force } = args;
            return await executeMeeting(ctx, exec, { topic, materials, maxRounds, peers, wait, force });
        },
    });
    ctx.tools.register({
        name: 'zuhui_resume',
        description: [
            '续跑一场未完成的组会。',
            '用法：当 zuhui 因超时、模型无响应、或你手动中止而没有跑完时，用本工具传回那次返回的 recordPath 里的会议 id。',
            '它读取已落盘的会议记录，重新组织同一场讨论；请求和路由匹配的成功阶段可复用缓存。配置或材料变化时可能需要重新调用模型。',
            '注意：续跑会覆盖同一个 meetingId 的 .json 与 .live.md；原始记录不保留副本，需要留档请先复制。',
        ].join('\n'),
        parameters: {
            type: 'object',
            properties: {
                meetingId: { type: 'string', description: '会议 ID（对应记录文件名去掉 .json 后缀）' },
            },
            required: ['meetingId'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    meetingId: { type: 'string' },
                    status: { type: 'string', enum: ['consensus', 'disagreement', 'degraded', 'error'] },
                    rounds: { type: 'number' },
                    summaryMarkdown: { type: 'string' },
                    recordPath: { type: 'string' },
                    rolesUsed: { type: 'array', items: { type: 'string' } },
                    unresolvedIssues: { type: 'number' },
                    errors: { type: 'array', items: { type: 'string' } },
                    questionsForUser: { type: 'array', items: { type: 'string' } },
                    // 宿主 0.2.2 起 type 只接受单串：可空对象用 oneOf 表达。
                    resumedFrom: { oneOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }] },
                    cacheHits: { type: 'number' },
                },
                required: ['meetingId', 'status', 'rounds', 'summaryMarkdown', 'recordPath', 'rolesUsed', 'unresolvedIssues', 'errors', 'questionsForUser', 'resumedFrom', 'cacheHits'],
            },
            render: (_args, value) => [{ type: 'text', text: value.summaryMarkdown }],
        },
        async execute(args, exec) {
            const meetingId = String((args && args.meetingId) || '').trim();
            if (!/^[A-Za-z0-9._-]+$/.test(meetingId)) {
                throw new Error('zuhui_resume: meetingId 非法（只允许字母数字与 . _ -）：' + meetingId);
            }
            const cfg = await loadConfig(ctx);
            const outputDir = cfg.defaults.outputDir || CODE_DEFAULTS.outputDir;
            const file = join(recordDir(exec, outputDir), meetingId + '.json');
            let old;
            try {
                old = JSON.parse(await readFile(file, 'utf8'));
            }
            catch (error) {
                throw new Error('zuhui_resume: 读不到会议记录 ' + file + '：' + String((error && error.message) || error));
            }
            if (!old || typeof old !== 'object' || !Array.isArray(old.stages)) {
                throw new Error('zuhui_resume: 记录格式不合法（缺 stages）：' + file);
            }
            if (old.meetingId !== meetingId)
                throw new Error('zuhui_resume: 会议记录 ID 与文件名不一致');
            const replay = resumeArgsFrom(old);
            if (replay.topic.length === 0) {
                throw new Error('zuhui_resume: 记录里没有议题，无法续跑：' + file);
            }
            return await executeMeeting(ctx, exec, Object.assign({}, replay, { __resumeRecord: old }));
        },
    });
    ctx.tools.register({
        name: 'zuhui_status',
        description: [
            '查看一场组会的实时进度（只读，不阻塞）。',
            '用法：zuhui(wait:false) 返回 meetingId 后调用本工具；或会议跑到一半你想知道现在到哪了。',
            '返回 lines 是自上一条之后**新增**的时间线，since 传上次返回的 cursor 即可只拿增量；不传则返回全部。',
        ].join('\n'),
        parameters: {
            type: 'object',
            properties: {
                meetingId: { type: 'string', description: '会议 id' },
                since: { type: 'number', description: '游标：只要序号 >= since 的新增行。不传 = 从头返回。' },
            },
            required: ['meetingId'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    meetingId: { type: 'string' },
                    status: { type: 'string' },
                    done: { type: 'boolean' },
                    elapsedMs: { type: 'number' },
                    cursor: { type: 'number' },
                    lines: { type: 'array', items: { type: 'string' } },
                    recordPath: { type: 'string' },
                    error: { type: 'string' },
                },
                required: ['meetingId', 'status', 'done', 'elapsedMs', 'cursor', 'lines', 'recordPath', 'error'],
            },
            render: (_args, value) => [{ type: 'text', text: (value.lines || []).join('\n') || ('（暂无新增进度）status=' + value.status) }],
        },
        async execute(args, exec) {
            const meetingId = String((args && args.meetingId) || '').trim();
            if (!/^[A-Za-z0-9._-]+$/.test(meetingId)) {
                throw new Error('zuhui_status: meetingId 非法：' + meetingId);
            }
            const since = Number.isSafeInteger(args && args.since) && args.since > 0 ? Number(args.since) : 0;
            let record;
            let done = false;
            let status = 'unknown';
            let errorText = '';
            let startedAt = 0;
            let finishedAt = 0;
            const cfg = await loadConfig(ctx);
            const directory = recordDir(exec, cfg.defaults.outputDir || CODE_DEFAULTS.outputDir);
            const live = MEETINGS.get(directory)?.get(meetingId);
            if (live) {
                record = live.record;
                done = live.done;
                status = live.status;
                errorText = live.error || '';
                startedAt = live.startedAt;
                finishedAt = live.finishedAt;
            }
            else {
                // 插件重载 / 进程重启后回退到磁盘记录
                const file = join(directory, meetingId + '.json');
                try {
                    record = JSON.parse(await readFile(file, 'utf8'));
                }
                catch (err) {
                    throw new Error('zuhui_status: 找不到这场会议的运行状态或记录 ' + file + '：' + String((err && err.message) || err));
                }
                record.recordPath = file;
                done = typeof record.finishedAt === 'string' && record.finishedAt.length > 0;
                status = done ? (record.status ?? recordStatus(record)) : 'running';
                errorText = typeof record.error === 'string' ? record.error : '';
                startedAt = Date.parse(String(record.startedAt || '')) || 0;
                finishedAt = done ? (Date.parse(String(record.finishedAt || '')) || 0) : 0;
            }
            const all = timelineLines(record);
            const lines = all.slice(since);
            const now = Date.now();
            return {
                meetingId,
                status,
                done,
                elapsedMs: startedAt > 0 ? Math.max(0, (finishedAt > 0 ? finishedAt : now) - startedAt) : 0,
                cursor: all.length,
                lines,
                recordPath: typeof record.recordPath === 'string' ? record.recordPath : '',
                error: errorText,
            };
        },
    });
}
