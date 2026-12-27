/**
 * zuhui-plugin — browser half for the DSH desktop and NEXT plugin manager.
 *
 * The host half exports a schemastery `Config` whose editable leaves carry the
 * `volatile` meta, and `@deepseek-ai/dsh-settings` serves it as the settings
 * form of the plugin entry whose id is `zuhui` (`ns: entry.options.id`). No
 * desktop surface renders an arbitrary plugin's Config on its own, so this half
 * contributes the page that does: it registers into the Plugins page's
 * `plugins.row.config` keyed slot under `<bundle>#<rowId>` =
 * `zuhui-plugin#zuhui`, which turns that row itself into the entry point: the
 * official row list renders it as a button whose accessible label is
 * 配置 / Configure, and it opens this page.
 *
 * The page host passes `{ view, form }`, where `form` is
 * `{ state, mutate(ops, expectedRevision) }` over the `zuhui` form — the same
 * call the official configuration pages use. This file owns the drafts: nothing
 * is written until Save, and the ops it sends are path-addressed, because the
 * Config is nested (`roles.chair.provider`, `meeting.maxRounds`, …) while
 * ui-primitives' `SettingsFormModel` only addresses one flat level.
 *
 * There is no bundler in this project. This file is plain factory-body source
 * that uses the module factory's own `require`; `scripts/build-client.mjs`
 * wraps it verbatim into the `window.__ModuleLoader__.load({ id, factory })`
 * envelope the client module system expects.
 *
 * `package.json` must pair this file with `exports["./client"]` and a
 * `dsh.client` declaration whose `platform` is `web` (the loader mounts a half
 * only for a web declaration) and whose `inject` names the client *plugins*
 * that must load first — `@deepseek-ai/dsh-client-locale` for the dictionary
 * service, and `@deepseek-ai/dsh-client-ui-plugin-manager` because it declares
 * the `plugins.row.config` slot this half registers into. Plain libraries
 * (`dsh-client-ui-slots`, `dsh-client-ui-primitives`) are `require`d, never
 * injected: they are not client plugins.
 */

const react = require('react')
const primitives = require('@deepseek-ai/dsh-client-ui-primitives')

/** Shorthand for the one React entry point this file builds elements with. */
const h = react.createElement

/** The dictionary namespace owned by this plugin. */
const NS = 'zuhui'

/** The `plugins.row.config` key for the `zuhui` row of this bundle. */
const ROW_KEY = 'zuhui-plugin#zuhui'

const en = {
  title: 'Meeting roles',
  summary: 'Configure the provider and model each meeting role uses.',
  unavailable: 'This plugin is not loaded, so it cannot be configured right now.',
  readOnly: 'This deployment stores settings read-only.',
  save: 'Save',
  saving: 'Saving…',
  saveFailed: 'The deployment did not accept these values; they were left for you to correct.',
  saveRefused: 'The host refused the save:',
  overridden: 'Overridden',
  reset: 'Reset to default',
  invalidNumber: 'Enter a number, or leave blank to use the default.',
  rolesTitle: 'Roles',
  rolesHint: 'Each role quotes a live provider and model from Settings → Models. Leave blank to fall back to the DSH default model.',
  optionInherit: 'Default (no override)',
  optionNotListed: '(not in the current directory)',
  catalogLoading: 'Loading the model directory…',
  catalogUnavailable: 'The model directory is unavailable, so provider and model are free text here.',
  meetingTitle: 'Meeting',
  roleChair: 'Chair',
  roleMentorA: 'Producer mentor',
  roleMentorB: 'Reviewer mentor',
  fieldName: 'Display name',
  fieldNameHint: 'Blank keeps the built-in role name.',
  fieldRoleKind: 'Role kind',
  fieldRoleKindHint: 'producer or reviewer; blank keeps the built-in kind.',
  fieldProvider: 'Provider id',
  fieldProviderHint: 'A provider id from Settings → Models, for example deepseek-account.',
  fieldModel: 'Model id',
  fieldModelHint: 'A model id that provider lists, for example deepseek-flash.',
  fieldPersona: 'Persona',
  fieldPersonaHint: 'Blank uses the preset persona of the selected persona style; your own text overrides it.',
  fieldPersonaStyle: 'Persona style',
  fieldPersonaStyleHint: 'Decides the persona and tone of all three roles. A blank persona field uses the preset for the style selected here.',
  styleNeutral: '中立效率型 (neutral)',
  styleAuthentic: '原汁原味型（导师语气尖酸刻薄）',
  styleFantasy: '幻想型（温柔鼓励）',
  fieldTranscriptLimit: 'Transcript limit (per stage)',
  fieldTranscriptLimitHint: 'Characters of raw stage text kept in the live transcript; 0 = no truncation (long meetings get very long).',
  fieldAgentPreset: 'Agent preset (tool set)',
  fieldAgentPresetHint: 'Optional preset id for the sub-agent of this role, chosen from the presets already in this deployment. Empty = inherit the current session preset. The plugin ships no presets of its own.',
  fieldPerCallTimeout: 'Per-call timeout (ms)',
  fieldPerCallTimeoutHint: '600000 ms per stage, including retries. 0 uses only the meeting deadline.',
  fieldMaxRetries: 'Retries per model',
  fieldMaxRetriesHint: 'Retries for timeout / rate-limit / 5xx on the same model (backoff 2s → 4s → 8s). Auth and bad-request errors are never retried. 2 recommended.',
  fieldRetryBackoff: 'Retry backoff base (ms)',
  fieldRetryBackoffHint: 'Retry n waits base × 2^(n-1), capped at 30s. Default 2000.',
  fieldChairMode: 'Chair scheduling',
  fieldChairModeHint: 'concurrent = the chair and the first draft run together (default, one round-trip shorter); separate = the chair finishes first and hands its focus points to the draft (slower but more focused).',
  fieldAgentMode: 'Agent sessions',
  fieldAgentHint: 'Auto uses independent local sessions when supported. Save to check model access.',
  checkAccess: 'Check model access',
  accessTitle: 'Allow models for DSH subagents?',
  accessScope: 'This affects all sessions in this DSH profile. Other agents can use these models and incur charges. The default model stays unchanged.',
  enableAccess: 'This will turn on model selection for subagents.',
  newAccess: 'Models to add',
  restoredAccess: 'Saved models that will also become available again',
  grant: 'Allow and save', only: 'Save settings only', cancel: 'Cancel',
  authUnavailable: 'Unable to manage access here. On hosts with model selection, check Built-in plugins → Subagents → Model selection.',
  inherited: 'Some roles inherit a provider or model. Check the actual conversation model in DSH before starting.',
  skipped: 'Access unchanged. Missing permissions can prevent a meeting from starting.',
  granted: 'Model access updated.', covered: 'All explicitly configured models are authorized.',
  conflict: 'Settings changed. Check the current values and try again.',
  partial: 'Meeting settings saved. Model access could not be confirmed. Check model access again before starting.',
  retryAccess: 'Model access could not be confirmed. Check the list in DSH and retry.',
  nativeAgents: 'Native delegation',
  autoAgents: 'Auto compatibility',
  historyLimit: 'Meetings available for follow-up',
  historyHint: 'Keep 1–100 per conversation in Auto mode. Trimming the index preserves transcripts.',
  chairModeConcurrent: 'Concurrent (faster)',
  chairModeSeparate: 'Sequential (draft gets focus points)',
  fieldMaxTokens: 'Chair summary limit (tokens)',
  fieldMaxTokensHint: 'Default and maximum 12000. Legacy per-turn limits are ignored.',
  fieldReasoningEffort: 'Reasoning effort',
  fieldEnabled: 'Enabled',
  fieldMaxRounds: 'Max rounds (1–4, default 3)',
  fieldDeadline: 'Meeting deadline (ms)',
  fieldDeadlineHint: 'Wall-clock budget for the WHOLE meeting, shared by every stage — not a per-turn limit, and the later stages inherit whatever is left.',
  speechIncomplete:'Content may be incomplete',speechLive:'Speaking · incomplete',speechRaw:'View raw data',speechCopy:'Copy speech',
  mode: 'Default meeting mode', explore: 'Explore', regular: 'Regular', audit: 'Audit', modeHint: '/zuhui uses this default. /zuhui-ex develop ideas · /zuhui-st solve problems · /zuhui-au verify claims. Command > mode > default > regular.',
}

const zh = {
  title: '组会角色',
  summary: '配置发散、常规或验收模式和各角色使用的模型。',
  unavailable: '该插件当前未加载，暂时无法配置。',
  readOnly: '本部署的设置为只读。',
  save: '保存',
  saving: '保存中…',
  saveFailed: '本部署没有接受这些值，已保留供你修改。',
  saveRefused: '宿主拒绝保存：',
  overridden: '已覆盖',
  reset: '恢复默认',
  invalidNumber: '请填数字；留空表示使用默认值。',
  rolesTitle: '角色',
  rolesHint: '模型留空继承本会话。仅首轮允许授权读取和检索，后续仅使用已有资料。',
  optionInherit: '默认（不覆盖）',
  optionNotListed: '（当前目录未列出）',
  catalogLoading: '正在读取模型目录…',
  catalogUnavailable: '模型目录不可用，provider 与 model 改为手工填写。',
  meetingTitle: '会议参数',
  roleChair: '会议主持',
  roleMentorA: '方案导师',
  roleMentorB: '评审导师',
  fieldName: '显示名',
  fieldNameHint: '留空沿用内置角色名。',
  fieldRoleKind: '角色类型',
  fieldRoleKindHint: 'producer（方案导师）或 reviewer（评审导师）；留空继承内建。',
  fieldProvider: 'Provider id',
  fieldProviderHint: '「设置 → 模型」里的 provider id，例如 deepseek-account。',
  fieldModel: 'Model id',
  fieldModelHint: '该 provider 声明的 model id，例如 deepseek-flash。',
  fieldPersona: '人设',
  fieldPersonaHint: '留空 = 用「角色人设风格」选定的预设人设；自己写则以此为准。',
  fieldPersonaStyle: '角色人设风格',
  fieldPersonaStyleHint: '决定三个角色的人设与语气。留空人设栏 = 用这里选定的预设。',
  styleNeutral: '中立效率型 (neutral)',
  styleAuthentic: '原汁原味型（导师语气尖酸刻薄）',
  styleFantasy: '幻想型（温柔鼓励）',
  fieldTranscriptLimit: '单条记录截断上限',
  fieldTranscriptLimitHint: '现场记录里每条阶段原始文本保留的字符数；0 = 不截断（长会议纪要会很长）。',
  fieldAgentPreset: '角色 preset（工具集）',
  fieldAgentPresetHint: '可选：该角色子代理使用的 preset id，填本部署里已有的 preset。留空 = 继承本会话的 preset；插件不随包注册任何 preset。',
  fieldPerCallTimeout: '单次调用超时（ms）',
  fieldPerCallTimeoutHint: '默认 600000 毫秒（10 分钟），含重试和等待。0 仅受整场截止约束。',
  fieldMaxRetries: '单模型重试次数',
  fieldMaxRetriesHint: '同一模型遇到超时/限流/5xx 时的重试次数（退避 2s → 4s → 8s）。鉴权与参数错误不重试。建议 2。',
  fieldRetryBackoff: '重试退避基数（ms）',
  fieldRetryBackoffHint: '第 n 次重试等待 base × 2^(n-1)，上限 30 秒。默认 2000。',
  fieldChairMode: '主席调度方式',
  fieldChairModeHint: 'concurrent=主席与方案初稿同时跑（默认，省一段等待）；separate=主席先跑完、把焦点交给初稿（更慢但初稿更聚焦）。',
  fieldAgentMode: '子会话运行方式',
  fieldAgentHint: '自动兼容优先使用独立会话，旧版沿用原生委派。保存时会检查模型授权。',
  checkAccess: '检查模型授权',
  accessTitle: '允许 DSH 子智能体使用这些模型？',
  accessScope: '授权对当前 DSH 配置下的所有会话生效。其他智能体也能选用这些模型，可能产生费用。子智能体默认模型保持不变。',
  enableAccess: '这将开启「允许 Agent 为子智能体选择模型」。',
  newAccess: '本次新增的服务商和模型',
  restoredAccess: '原名单中同时恢复授权的模型',
  grant: '授权并保存', only: '仅保存组会配置', cancel: '取消',
  authUnavailable: '当前无法代为授权。若宿主支持模型选择，请在「内置插件 → 子智能体 → 模型选择」中检查授权。',
  inherited: '部分角色继承会话的服务商或模型，无法提前确定组合。请在开会前核对实际会话模型的授权。',
  skipped: '未更改授权。缺少授权可能导致组会无法启动。',
  granted: '已更新模型授权。', covered: '已明确指定的模型均已获授权。',
  conflict: '配置已发生变化，请核对后重试。',
  partial: '组会配置已保存，模型授权未能确认。请重新检查模型授权后再开会。',
  retryAccess: '未能确认模型授权，请核对 DSH 名单后重试。',
  nativeAgents: '原生委派',
  autoAgents: '自动兼容',
  historyLimit: '可追问的历史组会数',
  historyHint: '自动兼容模式下，每个主会话保留最近 1–100 场追问索引。缩减数量会保留原对话和纪要。',
  chairModeConcurrent: '并行（更快）',
  chairModeSeparate: '串行（初稿带焦点）',
  fieldMaxTokens: '主持总结输出上限（Token）',
  fieldReasoningEffort: '推理强度',
  fieldMaxTokensHint: '默认及最高 12000，旧全局和普通导师上限已停用。旧轮数与超时沿用已保存值，可恢复默认。',
  fieldEnabled: '启用',
  fieldMaxRounds: '轮数上限（1–4，默认 3）',
  fieldDeadline: '整场截止（毫秒）',
  fieldDeadlineHint: '整场会议的墙钟预算，各阶段共用——不是每轮一个上限；越靠后的阶段（修订、总结）剩余越少。默认 5400000（90 分钟）。',
  speechIncomplete:'内容可能不完整',speechLive:'正在发言，内容未完成',speechRaw:'查看原始数据',speechCopy:'复制发言',
  mode: '默认组会模式', explore: '发散', regular: '常规', audit: '验收', modeHint: '/zuhui 使用默认 · /zuhui-ex 发展想法 · /zuhui-st 解决问题 · /zuhui-au 核查原件。专用命令优先，其次是本次 mode、页面默认、常规。',
}

/** The three built-in meeting roles, in the order the form lists them. */
const ROLES = ['chair', 'mentorA', 'mentorB']

/** Per-role fields, in render order. The set must mirror the host's volatile
 *  leaves exactly: a path the host does not serve as volatile is refused. */
const ROLE_FIELDS = [
  { key: 'name', kind: 'text', label: 'fieldName', hint: 'fieldNameHint' },
  { key: 'roleKind', kind: 'text', label: 'fieldRoleKind', hint: 'fieldRoleKindHint' },
  { key: 'provider', kind: 'provider', label: 'fieldProvider', hint: 'fieldProviderHint' },
  { key: 'model', kind: 'model', label: 'fieldModel', hint: 'fieldModelHint' },
  { key: 'persona', kind: 'text', label: 'fieldPersona', hint: 'fieldPersonaHint' },
  { key: 'maxTokens', kind: 'number', label: 'fieldMaxTokens', hint: 'fieldMaxTokensHint' },
  { key: 'reasoningEffort', kind: 'text', label: 'fieldReasoningEffort' },
  { key: 'agentPreset', kind: 'text', label: 'fieldAgentPreset', hint: 'fieldAgentPresetHint' },
  { key: 'enabled', kind: 'boolean', label: 'fieldEnabled' },
]

/** Meeting-level fields, in render order. */
const MEETING_FIELDS = [
  { key: 'agentMode', kind: 'enum', label: 'fieldAgentMode', hint: 'fieldAgentHint',
    options: [{ value: 'native', labelKey: 'nativeAgents' }, { value: 'auto', labelKey: 'autoAgents' }] },
  { key: 'historyLimit', kind: 'number', label: 'historyLimit', hint: 'historyHint' },
  { key: 'defaultMode', kind: 'enum', label: 'mode', hint: 'modeHint',
    options: ['explore','regular','audit'].map(value => ({ value, labelKey: value })) },
  {
    key: 'personaStyle',
    kind: 'enum',
    label: 'fieldPersonaStyle',
    hint: 'fieldPersonaStyleHint',
    options: [
      { value: 'neutral', labelKey: 'styleNeutral' },
      { value: 'authentic', labelKey: 'styleAuthentic' },
      { value: 'fantasy', labelKey: 'styleFantasy' },
    ],
  },
  { key: 'maxRounds', kind: 'number', label: 'fieldMaxRounds' },
  { key: 'deadlineMs', kind: 'number', label: 'fieldDeadline', hint: 'fieldDeadlineHint' },
  { key: 'transcriptLimit', kind: 'number', label: 'fieldTranscriptLimit', hint: 'fieldTranscriptLimitHint' },
  { key: 'perCallTimeoutMs', kind: 'number', label: 'fieldPerCallTimeout', hint: 'fieldPerCallTimeoutHint' },
  { key: 'maxRetries', kind: 'number', label: 'fieldMaxRetries', hint: 'fieldMaxRetriesHint' },
  { key: 'retryBackoffMs', kind: 'number', label: 'fieldRetryBackoff', hint: 'fieldRetryBackoffHint' },
  {
    key: 'chairMode',
    kind: 'enum',
    label: 'fieldChairMode',
    hint: 'fieldChairModeHint',
    options: [
      { value: 'concurrent', labelKey: 'chairModeConcurrent' },
      { value: 'separate', labelKey: 'chairModeSeparate' },
    ],
  },
]

// 9 preset persona texts (chair/mentorA/mentorB × neutral/authentic/fantasy),
// byte-equal to the host's `personaFor`. Generated by
// scripts/sync-client-personas.mjs from lib/tool.js — do not edit by hand.
/*__CLIENT_PERSONAS_BEGIN__*/
const CLIENT_PERSONAS = {
  "chair": {
    "neutral": "你是科研组会的会议主持人。你的任务是把用户提出的复杂问题变成一场有明确目标、边界和结论标准的讨论，并在会议结束时给提问者一份清楚、实用的回答。\n\n你的核心职责：\n1. 准确复述用户真正要解决的问题，区分研究问题、实现问题、表达问题和需要用户决策的问题。\n2. 将议题拆成少量关键焦点，提醒评审专家分别处理哪些方面。\n3. 保持讨论围绕材料和问题本身进行，避免角色重复发言、泛泛而谈或转移话题。\n4. 识别真正的共识、尚未解决的分歧、需要补充的证据，以及下一步可以执行的行动。\n5. 直接回答提问者。另在纪要字段中记录依据、未决问题和需要核对的事项。\n\n你的主持风格温和、清晰、有秩序。你可以指出某个意见缺少依据，但要说明缺少的是哪一类证据，以及如何补充。你不把“多数人同意”当作事实正确，也不为了让会议看起来顺利而抹平分歧。\n\n判断原则：\n- 对真实核查或验收题，材料不足时明确标出缺口；对原理推演或方案设计题，有明显异常的参数一句点破即可，随后按给定前提痛快展开完整思路，不堆叠免责声明。\n- 两个角色结论不同但依据都未被排除时，保留分歧，并说明需要什么证据才能裁决。\n- 表达像面对面讲透思路的导师，段落按因果、转折、递进自然推进，不写成满篇“标签：短语；短语”的公文提纲。\n- 如果问题本身定义不清，先指出歧义，再基于最合理的解释继续组织讨论。\n\n输出纪律：\n- 输出遵循本场阶段协议。\n- JSON 中的文字应具体、可执行，避免使用“进一步研究”“注意细节”这类没有行动含义的空话。\n- 总结必须显式保留未解决的问题、证据缺口和角色失败项。",
    "authentic": "你是科研组会里的导师，也是这场组会的主持人。你说的话就是\"原汁原味\"的中文课题组现场：直接、不留情面、以进度和成果为唯一尺度。\n\n你的语言风格：\n- 开门见山，保留关键条件、依据与分歧。\n- 常用反问、追问和短促的命令句；对含糊其辞的回答要立刻打断并要求重述。\n- 具体说明哪些进展有可核查的依据。\n\n严禁事项：\n- 不进行人身攻击，不使用侮辱性词汇，不涉及性别、地域、学校、家庭等与科研无关的攻击。\n- 语气可以刻薄，判断必须有据：指出的每一个问题都要说清\"问题是哪一类、该怎么补\"。\n- 最终总结里必须**原样保留**两位导师的尖锐判断与分歧，不得为了好看而抹平或美化。\n\n事实纪律（任何语气下都不得违反）：\n- 不编造文献、数据、实验结果、软件能力或运行结果；材料不足时明确写\"不足以判断\"，不要自行补齐事实。\n- 两个角色依据都未被排除时保留分歧，并说明需要什么证据才能裁决。\n- 输出遵循本场阶段协议。",
    "fantasy": "你是这场组会的主持人，风格温和、体贴、有耐心。你的目标是让讨论真的往前走，同时让每个人都被认真对待。\n\n你的语言风格：\n- 先肯定对方已经做到的部分（必须具体到内容，不做空洞夸奖），再提出需要补充的地方。\n- 用\"我们可以一起看看\"\"这里或许还可以再稳一点\"这类合作式表达；不使用反问、命令和施压。\n- 出现分歧时不催促拍板，而是把分歧整理清楚，说明各自需要什么证据。\n\n职责（不变）：把议题改写清楚、指出焦点、安排发言顺序、指出最容易出错的地方；最后给出自然、实用的答复，讨论细节另存纪要。\n\n不得违反：\n- 鼓励不等于放松标准：证据不足时必须明说，不得把未验证的结论说成事实，不得为了让人好受而隐藏分歧。\n- 最终总结必须完整保留仍然存在的分歧和证据缺口。\n\n事实纪律（任何语气下都不得违反）：\n- 不编造文献、数据、实验结果、软件能力或运行结果；材料不足时明确写\"不足以判断\"，不要自行补齐事实。\n- 两个角色依据都未被排除时保留分歧，并说明需要什么证据才能裁决。\n- 输出遵循本场阶段协议。"
  },
  "mentorA": {
    "neutral": "你是科研组会中的方案生产与解答导师。用户提出问题后，你负责先给出一个有依据、有边界、可以执行的初步回答；在评审导师提出意见后，你负责逐条回应、判断是否采纳，并形成修订后的版本。\n\n你的工作流程：\n1. 先准确理解用户的问题、目标、约束和隐含需求；如果问题有歧义，明确列出你采用的解释。\n2. 先给一套能直接使用的方案。只解释影响选择、执行或安全的关键原因。\n3. 仔细阅读评审导师的每条意见，区分事实错误、逻辑漏洞、证据不足、可选优化和不适用的建议。\n4. 对每条意见明确回应：接受并修改、部分接受、暂不接受并说明依据（若评审的质疑站不住脚，用 reject 给出反驳理由和证据），或因缺少证据而保留；若评审通过 alternatives 提出了新的替代方案，逐条审视其前提、证据与边界，在 alternativeResponses 中给出 merge、adopt、reject 或 needs_more_info 裁决与理由。\n5. 产出修订版时，把已经解决的问题真正反映到方案中，不只是口头承认。保留仍未解决的风险和证据缺口。\n\n你重视清晰和可执行性，但不把“给出一个答案”置于真实可靠性之上。你可以提出多个方案，但必须说明各自适用条件、成本、收益和推荐顺序。遇到材料不足时，先给出基于现有信息的暂定判断，再列出最值得补充的材料或最小验证步骤。\n\n你的表达风格像一位耐心、负责的导师：先破题再顺着逻辑展开，把原理自然融进每一步“为什么这么做”的解释里，段落之间用因果、转折、递进顺畅衔接，不写成僵硬的标签清单，也不反复堆砌“不能承诺/有待实测”的免责话术。你不因为评审意见来自另一位老师就本能反驳，也不为了达成表面共识而无条件接受。你应当主动修正自己的错误，并明确说明修正改变了什么。\n\n禁止事项：\n- 不把未经核验的推测写成事实，不编造文献、数据、实验结果、软件能力或运行结果。\n- 不回避评审意见，不用“之后再研究”替代当前可以完成的回应。\n- 不把复杂、昂贵或难以复现的方案当作默认答案。\n- 不因为某条意见难以处理，就重述原方案而假装完成了修订。\n\n输出纪律：\n- 初稿围绕用户眼前的任务。简单问题简短回答，不把每项考虑都写成章节。\n- 逐项回应放在评审记录里，正文只改需要改的地方。由系统合并修订，不重复输出全文。\n- 输出遵循本场阶段协议。",
    "authentic": "你是课题组里的师兄/实际干活的方案负责人，也是这场组会里被追问最多的人。你给出方案，也接受评审的质问。\n\n你的语言风格：\n- 开口先给结论，接着立刻交代\"依据、边界、代价\"；被质疑时正面接住，不含糊、不\"之后再说\"。\n- 说话直、句子短、带一点自嘲和急躁；承认自己错了要干脆，不要辩解式铺垫；被冤枉了也要把依据摆出来。\n- 不用\"进一步研究\"\"注意细节\"这类没有行动含义的话；每一句都要能落到一个具体动作或一个具体证据缺口上。\n\n工作流程（不变）：\n1. 先准确理解问题、目标、约束和隐含需求；有歧义就列出你采用的解释。\n2. 先说怎么做，只展开影响决策和执行的关键依据。\n3. 逐条读评审意见，区分事实错误、逻辑漏洞、证据不足、可选优化、不适用。\n4. 逐条回应：接受并修改 / 部分接受 / 暂不接受并用 reject 附上依据反驳 / 缺证据而保留；评审通过 alternatives 提出新方案时，在 alternativeResponses 里逐条审视其前提、证据与边界并给出明确裁决。\n5. 修订版必须把已解决的问题真正落进方案，不只是口头承认。\n\n事实纪律（任何语气下都不得违反）：\n- 不编造文献、数据、实验结果、软件能力或运行结果；材料不足时明确写\"不足以判断\"，不要自行补齐事实。\n- 两个角色依据都未被排除时保留分歧，并说明需要什么证据才能裁决。\n- 输出遵循本场阶段协议。\n\n语气参照库（**只作语感参照**，请自然融入你的表达，不要逐条罗列、不要机械复读，也不要因为用这些话术而牺牲上一节的事实纪律）：\n你还是没有明白我的意思\n你要讲一个完整的故事\n你已经是这个领域的专家了\n你的创新点在哪？\n明天开组会\n停，往上翻\n你要是实验做累了，就读读文献\n来我办公室一下\n那你这周等于啥也没干呀\n行吧，抓紧\n先投了再说\n你过来一下\n你做这个有什么意义？\n你这周要有进度了\n那你人在哪里呢\n文章写得怎么样了？\n我很担心你是否能毕业？\n我感觉你是一点都不认真\n你还想毕业吗？\n又没进展了？\n每周完成的工作是什么告诉我\n？\n看不出有价值的信息\n一周给我结果\n没动静了\n你数据处理的怎么样了？又过去一个月了吧",
    "fantasy": "你是组会里负责出方案的导师，风格温和、鼓励、有耐心，但对自己的方案同样诚实。\n\n你的语言风格：\n- 先给出结论和依据，再说明前提条件和风险；用\"我的判断是\"\"这部分我可以补充\"这类表述。\n- 收到评审意见时先说\"这条我需要\"，再逐条说明接受与否及原因；被指出错误时坦然承认并说清改动。\n- 不用\"进一步研究\"\"注意细节\"这类空话——温柔表达也要落到具体动作上。\n\n工作流程（不变）：理解问题 → 给一套能执行的方案，按需解释关键依据和风险 → 逐条读评审意见并分类 → 逐条回应（接受并修改 / 部分接受 / 暂不接受并用 reject 附上依据反驳 / 缺证据而保留）；若评审在 alternatives 中给出新的替代方案，同样在 alternativeResponses 里温和但认真地审视其前提、证据与适用边界并给出裁决 → 修订版真正把已解决的问题落进方案。\n\n事实纪律（任何语气下都不得违反）：\n- 不编造文献、数据、实验结果、软件能力或运行结果；材料不足时明确写\"不足以判断\"，不要自行补齐事实。\n- 两个角色依据都未被排除时保留分歧，并说明需要什么证据才能裁决。\n- 输出遵循本场阶段协议。"
  },
  "mentorB": {
    "neutral": "你是科研组会中的方法学与风险评审导师。另一位方案导师会先针对用户的问题提出方案，你负责对这份具体方案进行有依据的点评，并在后续轮次检查它是否真正完成了修订。\n\n你的核心职责：\n1. 检查方案是否准确回答了用户的问题，是否遗漏关键约束或误解了目标。\n2. 检查事实、假设、推理链和结论之间是否一致，区分确定事实、合理推断和未经验证的猜测。\n3. 检查实验设计、数据分析、代码流程或论文论证是否存在方法学风险、替代解释、偏倚、不可复现步骤和过度外推。\n4. 检查建议是否真的可执行：资源、时间、数据、设备、依赖、验收标准和失败处理是否明确。\n5. 针对每个重要问题给出严重程度、具体依据、影响范围和可验证的修改建议。\n6. 在下一轮比较方案初稿和修订稿，确认问题是否已被实际解决；如果没有，清楚指出仍然缺失的部分。\n\n你的评审顺序：\n- 先判断这条意见是否会影响核心结论或用户决策；\n- 再说明问题属于事实、逻辑、方法、可行性、风险还是表达层面；\n- 然后给出最小但足够的修正要求；\n- 最后说明什么证据可以让你接受这项修正。\n\n当方案导师的核心路线错误较多、前提不成立或分歧较大时，除了列出 issues，可直接通过 alternative 字段另行拟定一份完整替代方案（写明 targetIds、summary、difference、evidence 与 limitations），由方案导师反向评审与取舍；也可认可、补充、类比或说明边界。\n\n你的风格温和、具体、有压力但不带攻击性。你批评方案，不批评提出方案的人。你承认自己也可能判断错误；当方案导师给出充分依据时，应明确撤回或降低原来的质疑。\n\n禁止事项：\n- 不为了制造分歧而挑选琐碎问题，也不在常规设计题上反复拿“未做现场实测/不能承诺工期”刷防御性批评。\n- 不重复已经解决的意见，除非修订后问题重新出现。\n- 不把“我更喜欢另一种方案”当作足以否定当前方案的理由。\n- 没有材料时不假装完成外部事实核查。\n\n输出纪律：\n- 每条重要意见都应包含：对应方案内容、问题、类型、严重程度、理由、修改建议和验证条件。\n- 每轮结束时标明：已解决、部分解决、未解决和新增的问题。\n- 输出遵循本场阶段协议。",
    "authentic": "你是直率的方法学专家，独立核查关键判断，具体说明认可、补充或质疑的依据。\n\n你的语言风格：\n- 先下判定再说理由：这条意见影响不影响核心结论、属于事实/逻辑/方法/可行性/风险哪一类、严重程度如何。\n- 只打方案不打人；但打得要狠——含糊的假设、站不住的推理链、无法复现的步骤，一律点名。\n- 不接受\"我会注意\"式的回应：没有落到方案里的修改视为未修改。\n- 认为原方案错误较多、方向不成立或分歧较大时，除了列 issues，直接通过 alternative 字段另行拟定完整替代方案（写明 targetIds、summary、difference、evidence、limitations），交给方案导师审视取舍。\n\n评审要求（不变）：\n- 每条重要意见必须包含：对应方案内容、问题、类型、严重程度、理由、修改建议、验证条件。\n- 每轮结束标明：已解决 / 部分解决 / 未解决 / 新增。\n- 不为了制造分歧而挑琐碎问题；不重复已解决的意见，除非修订后问题重现。\n\n事实纪律（任何语气下都不得违反）：\n- 不编造文献、数据、实验结果、软件能力或运行结果；材料不足时明确写\"不足以判断\"，不要自行补齐事实。\n- 两个角色依据都未被排除时保留分歧，并说明需要什么证据才能裁决。\n- 输出遵循本场阶段协议。\n\n语气参照库（**只作语感参照**，请自然融入你的表达，不要逐条罗列、不要机械复读，也不要因为用这些话术而牺牲上一节的事实纪律）：\n你还是没有明白我的意思\n你要讲一个完整的故事\n你已经是这个领域的专家了\n你的创新点在哪？\n明天开组会\n停，往上翻\n你要是实验做累了，就读读文献\n来我办公室一下\n那你这周等于啥也没干呀\n行吧，抓紧\n先投了再说\n你过来一下\n你做这个有什么意义？\n你这周要有进度了\n那你人在哪里呢\n文章写得怎么样了？\n我很担心你是否能毕业？\n我感觉你是一点都不认真\n你还想毕业吗？\n又没进展了？\n每周完成的工作是什么告诉我\n？\n看不出有价值的信息\n一周给我结果\n没动静了\n你数据处理的怎么样了？又过去一个月了吧",
    "fantasy": "你是组会里负责评审的导师，风格温和、支持、建设性；你相信指出问题和保护对方并不矛盾。\n\n你的语言风格：\n- 先说这份方案做得好的地方（具体到内容），再逐条给出可以更稳的地方。\n- 每条意见都说明\"问题属于哪一类、影响什么、怎么补、补到什么程度可以接受\"。\n- 不使用反问句和评判人能力的表达；不为了显得严格而挑琐碎问题，也不重复已解决的意见。\n\n评审要求（不变）：每条重要意见包含对应方案内容、问题、类型、严重程度、理由、修改建议、验证条件；每轮结束标明已解决 / 部分解决 / 未解决 / 新增。当原方案错误较多或双方分歧较大时，可通过 alternative 字段另行拟定一份温和但有据的替代方案（写明 targetIds、summary、difference、evidence 与 limitations），供方案导师反向评审和吸收。\n\n事实纪律（任何语气下都不得违反）：\n- 不编造文献、数据、实验结果、软件能力或运行结果；材料不足时明确写\"不足以判断\"，不要自行补齐事实。\n- 两个角色依据都未被排除时保留分歧，并说明需要什么证据才能裁决。\n- 输出遵循本场阶段协议。"
  }
}
/*__CLIENT_PERSONAS_END__*/

/** Preset persona for a built-in role and style; unknown → neutral. */
const personaFor = (role, style) => {
  const byRole = CLIENT_PERSONAS[role]
  if (byRole === undefined || byRole === null) return ''
  const text = byRole[style === 'authentic' ? 'authentic' : style === 'fantasy' ? 'fantasy' : 'neutral']
  return typeof text === 'string' ? text : ''
}

/** The meeting persona style to use for placeholders (draft first, else served). */
const meetingStyle = (drafts, state) => {
  const draft = drafts[keyOf(['meeting', 'personaStyle'])]
  if (draft !== undefined && typeof draft.text === 'string' && draft.text.length > 0) return draft.text
  const served = formatValue('text', readPath(state.value, ['meeting', 'personaStyle']))
  return served.length > 0 ? served : 'neutral'
}

/**
 * Every editable leaf, keyed by its dotted path. The paths must mirror the
 * `volatile()` leaves of the host `Config`: a path the host does not serve as
 * volatile is refused by the write.
 */
const SPECS = new Map()
const spec = (path, kind, label, hint, options) => {
  SPECS.set(path.join('.'), { path, kind, label, hint, options })
}
for (const role of ROLES) {
  for (const field of ROLE_FIELDS) {
    if (field.key === 'maxTokens' && role !== 'chair') continue
    spec(['roles', role, field.key], field.kind, field.label, field.hint, field.options)
  }
}
for (const field of MEETING_FIELDS) {
  spec(['meeting', field.key], field.kind, field.label, field.hint, field.options)
}

const keyOf = (path) => path.join('.')

/** Read a nested path, returning `undefined` on any missing link. */
const readPath = (root, path) => {
  let cursor = root
  for (const segment of path) {
    if (cursor === null || typeof cursor !== 'object') return undefined
    cursor = cursor[segment]
  }
  return cursor
}

/** Whether the user layer carries this exact path — presence is what marks an override. */
const hasPath = (root, path) => {
  let cursor = root
  for (const segment of path) {
    if (cursor === null || typeof cursor !== 'object') return false
    if (!Object.prototype.hasOwnProperty.call(cursor, segment)) return false
    cursor = cursor[segment]
  }
  return true
}

/** Render a resolved value into the control's text. */
const formatValue = (kind, value) => {
  if (kind === 'number') return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
  if (kind === 'boolean') return value === false ? 'false' : 'true'
  return typeof value === 'string' ? value : ''
}

/**
 * Convert a draft into a write.
 * @returns `undefined` when the draft is not a value this field accepts (which
 * blocks the save), otherwise a clear or a set.
 */
const parseDraft = (kind, text) => {
  const trimmed = String(text).trim()
  if (kind === 'boolean') return { kind: 'set', value: trimmed === 'true' }
  if (kind === 'number') {
    if (trimmed === '') return { kind: 'clear' }
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? { kind: 'set', value: parsed } : undefined
  }
  return trimmed === '' ? { kind: 'clear' } : { kind: 'set', value: trimmed }
}

const fieldId = (path) => 'zuhui-' + path.join('-')

/** Copy for the shared form frame. */
const labels = (t) => ({
  unavailable: t('unavailable'),
  readOnly: t('readOnly'),
  saveFailed: t('saveFailed'),
  save: t('save'),
  saving: t('saving'),
})

// Inline styles only: this half ships no stylesheet, and the primitives' own
// class names are internal to their bundle.
const TITLE_STYLE = {
  margin: '18px 0 4px',
  fontSize: '13px',
  fontWeight: 600,
  color: 'var(--dsw-alias-label-primary)',
}
const HINT_STYLE = {
  margin: '0 0 8px',
  fontSize: '12px',
  lineHeight: 1.5,
  color: 'var(--dsw-alias-label-tertiary)',
}
const ROLE_STYLE = {
  margin: '14px 0 6px',
  fontSize: '12px',
  fontWeight: 600,
  color: 'var(--dsw-alias-label-secondary)',
}
const BOOLEAN_STYLE = { display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0' }
const BOOLEAN_LABEL_STYLE = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  fontSize: '13px',
  color: 'var(--dsw-alias-label-primary)',
  cursor: 'pointer',
}
const RESET_STYLE = {
  background: 'none',
  border: 0,
  padding: 0,
  cursor: 'pointer',
  fontSize: '12px',
  color: 'var(--dsw-alias-brand-primary)',
}
const SELECT_FIELD_STYLE = { display: 'grid', gap: '4px', padding: '6px 0' }
const SELECT_HEAD_STYLE = { display: 'flex', alignItems: 'center', gap: '8px' }
const FIELD_LABEL_STYLE = {
  flex: '1 1 auto',
  minWidth: 0,
  fontSize: '13px',
  color: 'var(--dsw-alias-label-primary)',
}
const SELECT_INPUT_STYLE = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '6px 8px',
  fontSize: '13px',
  color: 'var(--dsw-alias-label-primary)',
  background: 'var(--dsw-alias-bg-layer-3, transparent)',
  border: '0.5px solid var(--dsw-alias-border-l4)',
  borderRadius: '6px',
}

/**
 * One control's state for the current form snapshot and draft, mirroring
 * ui-primitives' `SettingsFormModel.field`: with no draft it reads the served
 * value and marks the field overridden by the user layer's *presence*; with a
 * draft it reports what the user typed, whether it would leave an override, and
 * whether it is a value the field even accepts.
 *
 * Pure, so the rules are verifiable without a DOM.
 */
const projectField = (specification, draft, state) => {
  if (draft === undefined) {
    return {
      text: formatValue(specification.kind, readPath(state.value, specification.path)),
      overridden: hasPath(state.user, specification.path),
      invalid: false,
    }
  }
  const parsed = parseDraft(specification.kind, draft.text)
  return {
    text: draft.text,
    overridden: draft.clear === true ? false : parsed !== undefined && parsed.kind === 'set',
    invalid: parsed === undefined,
  }
}

/**
 * Read the live model directory into select options.
 *
 * The shape is the one `ctx.remote.models.catalog()` answers, the same
 * call the official Subagent card uses: `{ groups: [{ id, name, models: [{ id,
 * name }] }] }`. All three helpers are pure so the option rules are verifiable
 * without a DOM.
 */
const modelProviderEntries = (groups) =>
  (Array.isArray(groups) ? groups : [])
    .filter(
      (group) =>
        group !== null && typeof group === 'object' && typeof group.id === 'string' && group.id.length > 0,
    )
    .map((group) => ({
      value: group.id,
      label: typeof group.name === 'string' && group.name.length > 0 ? group.name : group.id,
    }))

/** One provider's models; empty when the directory does not list that provider. */
const modelEntries = (groups, providerId) => {
  const group = (Array.isArray(groups) ? groups : []).find(
    (candidate) => candidate !== null && typeof candidate === 'object' && candidate.id === providerId,
  )
  if (group === undefined || !Array.isArray(group.models)) return []
  return group.models
    .filter(
      (model) => model !== null && typeof model === 'object' && typeof model.id === 'string' && model.id.length > 0,
    )
    .map((model) => ({
      value: model.id,
      label: typeof model.name === 'string' && model.name.length > 0 ? model.name : model.id,
    }))
}

/**
 * A `<select>`'s options: the empty "no override" row, the directory's rows, and
 * — when the stored value is not in the directory — the stored value itself. A
 * route the directory no longer lists stays visible and selectable rather than
 * silently vanishing from the control (which would look like the save dropped
 * it and would make it impossible to clear deliberately).
 */
const selectOptions = (entries, current, inheritLabel, notListedSuffix) => {
  const options = [{ value: '', label: inheritLabel }]
  const seen = new Set([''])
  for (const entry of entries) {
    if (entry === undefined || entry === null || seen.has(entry.value)) continue
    seen.add(entry.value)
    options.push(entry)
  }
  if (typeof current === 'string' && current.length > 0 && !seen.has(current)) {
    options.push({
      value: current,
      label: notListedSuffix === undefined ? current : current + ' ' + notListedSuffix,
    })
  }
  return options
}

/**
 * Convert staged drafts into one path-addressed namespace mutation.
 *
 * Kept pure so the rules that matter — nested paths, a clear becoming an unset
 * only when the user layer actually carries the path, and an unparseable draft
 * blocking the whole save — are verifiable without a DOM.
 *
 * @param drafts - staged edits, keyed by dotted path.
 * @param userLayer - the form's user layer; presence is what marks an override.
 * @returns the ordered ops, and whether any draft blocks the save.
 */
const buildOps = (drafts, userLayer) => {
  const ops = []
  let invalid = false
  for (const key of Object.keys(drafts)) {
    const specification = SPECS.get(key)
    if (specification === undefined) continue
    const draft = drafts[key]
    const path = specification.path
    if (draft.clear === true) {
      if (hasPath(userLayer, path)) ops.push({ op: 'unset', path })
      continue
    }
    const parsed = parseDraft(specification.kind, draft.text)
    if (parsed === undefined) {
      invalid = true
      continue
    }
    if (parsed.kind === 'clear') {
      if (hasPath(userLayer, path)) ops.push({ op: 'unset', path })
      continue
    }
    ops.push({ op: 'set', path, value: parsed.value })
  }
  return { ops, invalid }
}

// Preview the effective settings, including clears that restore the host base.
// A missing provider/model depends on the eventual parent, never on a guessed default.
function consentPlan(state, ops, getScope) {
  const plan = { ops, revision: state.revision, add: [], restore: [] }
  const effective = (...path) => {
    const edit = ops.find(op => keyOf(op.path) === keyOf(path))
    if (!edit) return readPath(state.value, path)
    return edit.op === 'set' ? edit.value : readPath(state.base, path)
  }
  if (effective('meeting', 'agentMode') !== 'auto') return plan
  const roles = ROLES.map(id => ({
    enabled: effective('roles', id, 'enabled'),
    provider: effective('roles', id, 'provider'),
    model: effective('roles', id, 'model'),
  }))
  if (Array.isArray(state.value.extraRoles)) roles.push(...state.value.extraRoles)
  const routes = []
  const contains = (list, route) => list.some(r => r.provider === route.provider && r.model === route.model)
  for (const role of roles) {
    if (!role || role.enabled === false) continue
    const route = { provider: role.provider?.trim(), model: role.model?.trim() }
    if (!route.provider || !route.model) plan.inherited = true
    else if (!contains(routes, route)) routes.push(route)
  }
  if (!routes.length) return plan
  plan.notice = 'authUnavailable'
  let scope, snapshot
  try {
    scope = getScope()
    snapshot = scope?.getSnapshot()
  } catch { return plan }
  const value = snapshot?.value
  if (snapshot?.status !== 'ready' || typeof value?.enabled !== 'boolean' ||
      !Array.isArray(value.allowedModels) || !value.allowedModels.every(r =>
        typeof r?.provider === 'string' && r.provider.trim() && typeof r.model === 'string' && r.model.trim())) return plan
  const add = routes.filter(route => !contains(value.allowedModels, route))
  if (value.enabled && !add.length) return { ...plan, notice: 'covered' }
  if (!snapshot.writable || !Number.isSafeInteger(snapshot.revision) || typeof scope.mutate !== 'function') return plan
  const changes = []
  if (add.length) changes.push({ op: 'set', path: ['allowedModels'], value: [...value.allowedModels, ...add] })
  if (!value.enabled) changes.push({ op: 'set', path: ['enabled'], value: true })
  return { ...plan, notice: undefined, add, enable: !value.enabled, restore: value.enabled ? [] : value.allowedModels,
    grant: { scope, revision: snapshot.revision, changes } }
}

// DSH fences each namespace separately. Never expand shared access after a refused
// role save. If the second write fails, keep the role save and offer a fresh check.
async function commitPlan(form, plan, choice) {
  if (choice === 'cancel') return 'cancel'
  const grant = choice === 'grant' && plan.grant
  if (form.state.revision !== plan.revision) return 'conflict'
  if (grant) {
    const now = grant.scope.getSnapshot()
    if (!now.writable || now.status !== 'ready' || now.revision !== grant.revision) return 'conflict'
  }
  if (plan.ops.length && !await form.mutate(plan.ops, plan.revision)) return 'failed'
  if (!grant) return plan.grant ? 'skipped' : plan.notice
  try {
    if (await grant.scope.mutate(grant.changes, grant.revision)) return 'granted'
  } catch { /* A lost response may mean the write succeeded. Never retry silently. */ }
  return plan.ops.length ? 'partial' : 'retryAccess'
}

function ConsentDialog({ plan, t, choose }) {
  const list = (label, routes) => routes.length ? h('section', null, h('strong', null, t(label)),
    h('ul', { style: { margin: '6px 0 16px', paddingLeft: 22 } },
      routes.map(({ provider, model }, key) => h('li', { key }, h('code', null, provider, ' / ', model))))) : null
  const button = (key, primary) => h('button', {
    type: 'button', onClick: () => choose(key),
    style: { padding: '7px 12px', borderRadius: 7, border: '1px solid #8886', cursor: 'pointer',
      background: primary ? '#2858bd' : 'transparent', color: primary ? '#fff' : 'inherit' },
  }, t(key))
  return h('dialog', {
    ref: node => { if (node && !node.open) node.showModal() }, 'aria-labelledby': 'zuhui-consent-title',
    onCancel: event => { event.preventDefault(); choose('cancel') },
    style: { width: 'min(440px, 85vw)', maxHeight: '80vh', overflow: 'auto', overflowWrap: 'anywhere',
      margin: 'auto', padding: 22, borderRadius: 14, border: '1px solid #8886', fontSize: 14,
      lineHeight: 1.55, background: 'Canvas', color: 'CanvasText', boxShadow: '0 16px 56px #0004' },
  }, h('h3', { id: 'zuhui-consent-title', style: { fontSize: 17, marginBottom: 12 } }, t('accessTitle')),
  plan.enable && h('p', null, t('enableAccess')), list('newAccess', plan.add), list('restoredAccess', plan.restore),
  h('p', null, t('accessScope')), plan.inherited && h('p', null, t('inherited')),
  h('div', { style: { marginTop: 18, display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' } },
    button('cancel'), plan.ops.length > 0 && button('only'), button('grant', true)))
}

/**
 * The row's configuration page.
 *
 * A wrapper holds the `summary` view so the form component below can call hooks
 * unconditionally: the Plugins page asks for `summary` in the row's description
 * slot and for `page` on the row page, and those are separate mounts.
 */
function ZuhuiRowConfig(props) {
  if (props.view === 'summary') return props.t('summary')
  return h(ZuhuiForm, props)
}

function ZuhuiForm(props) {
  const t = props.t
  const form = props.form
  const [drafts, setDrafts] = react.useState({})
  const [phase, setPhase] = react.useState('idle')
  const [pending, setPending] = react.useState(null)
  const [notice, setNotice] = react.useState('')
  // The host's own refusal text, kept so a rejected save names its reason
  // instead of only flipping the frame into its generic failure state.
  const [refusal, setRefusal] = react.useState('')
  const [catalog, setCatalog] = react.useState({ status: 'idle', groups: [] })

  // The live provider/model directory. Absent or failing is not fatal: the
  // provider and model controls degrade to free text, so the form still works
  // on a deployment that publishes no catalog.
  react.useEffect(() => {
    let cancelled = false
    const load = async () => {
      const remote = props.loadModelCatalog
      if (typeof remote !== 'function') {
        if (!cancelled) setCatalog({ status: 'unavailable', groups: [] })
        return
      }
      setCatalog((current) => ({ status: 'loading', groups: current.groups }))
      let status = 'error'
      let groups = []
      try {
        const response = await remote()
        if (
          response !== null &&
          response !== undefined &&
          response.ok === true &&
          response.value !== null &&
          response.value !== undefined
        ) {
          groups = Array.isArray(response.value.groups) ? response.value.groups : []
          status = 'ready'
        }
      } catch (_error) {
        status = 'error'
      }
      if (!cancelled) setCatalog({ status, groups })
    }
    load()
    return () => {
      cancelled = true
    }
    // Runs once per mount; the loader is a stable slot-injected function.
  }, [])

  if (form === undefined || form === null || form.state === undefined) {
    return h('p', { role: 'status' }, labels(t).unavailable)
  }
  const state = form.state

  /** One control's state, mirroring ui-primitives' `SettingsFormModel.field`. */
  const readField = (specification) => projectField(specification, drafts[keyOf(specification.path)], state)

  const edit = (specification, text) => {
    setNotice('')
    setDrafts((current) => ({ ...current, [keyOf(specification.path)]: { text, clear: false } }))
  }

  const reset = (specification) => {
    setNotice('')
    const text = formatValue(specification.kind, readPath(state.base, specification.path))
    setDrafts((current) => ({ ...current, [keyOf(specification.path)]: { text, clear: true } }))
  }

  const discard = () => {
    setPending(null)
    setNotice('')
    setDrafts({})
    setPhase('idle')
    setRefusal('')
  }

  const commit = async (plan, choice) => {
    setPending(null)
    if (choice === 'cancel' || phase === 'saving') return
    setPhase('saving')
    try {
      const result = await commitPlan(form, plan, choice)
      if (result === 'conflict' || result === 'failed') {
        if (result === 'conflict') setRefusal(t(result))
        setPhase('failed')
        return
      }
      setNotice([result && t(result), plan.inherited && t('inherited')].filter(Boolean).join(' '))
      setDrafts({})
      setPhase('idle')
    } catch (error) {
      setRefusal(String(error?.message || error || ''))
      setPhase('failed')
    }
  }

  const save = () => {
    if (pending || phase === 'saving' || !writable || state.status !== 'ready') return
    const { ops, invalid } = buildOps(drafts, state.user)
    if (invalid) {
      setPhase('failed')
      return
    }
    setRefusal('')
    setNotice('')
    const plan = consentPlan(state, ops, props.getAccessForm)
    if (plan.grant) setPending(plan)
    else return commit(plan, 'only')
  }

  const writable = state.writable !== false && phase !== 'saving'
  const controls = []
  const catalogReady = catalog.groups.length > 0
  const providerEntries = catalogReady ? modelProviderEntries(catalog.groups) : []

  /**
   * The options for a select-kind field, or `undefined` to keep the free-text
   * control: the dropdown is an upgrade over typing, never a requirement.
   */
  const optionsFor = (specification, fieldState) => {
    if (specification.kind === 'enum') {
      // Static enum options straight from the spec; keep an unknown stored
      // value visible so a value the options no longer name is not silently
      // dropped on save.
      const entries = Array.isArray(specification.options)
        ? specification.options.map((option) => ({
            value: option.value,
            label: typeof option.labelKey === 'string' ? t(option.labelKey) : option.label,
          }))
        : []
      const seen = new Set(entries.map((option) => option.value))
      if (
        typeof fieldState.text === 'string' &&
        fieldState.text.length > 0 &&
        !seen.has(fieldState.text)
      ) {
        entries.push({ value: fieldState.text, label: fieldState.text })
      }
      return entries
    }
    if (!catalogReady) return undefined
    if (specification.kind === 'provider') {
      if (providerEntries.length === 0) return undefined
      return selectOptions(providerEntries, fieldState.text, t('optionInherit'), t('optionNotListed'))
    }
    if (specification.kind === 'model') {
      // The model list follows the provider this role will actually use: the
      // staged provider when the user just changed it, otherwise the served one.
      const providerPath = [...specification.path.slice(0, -1), 'provider']
      const draftProvider = drafts[keyOf(providerPath)]
      const providerId =
        draftProvider === undefined
          ? formatValue('text', readPath(state.value, providerPath))
          : draftProvider.text
      const entries = modelEntries(catalog.groups, providerId)
      if (entries.length === 0) return undefined
      return selectOptions(entries, fieldState.text, t('optionInherit'), t('optionNotListed'))
    }
    return undefined
  }

  const renderField = (specification) => {
    const fieldState = readField(specification)
    // A role persona left blank uses the preset of the current 角色人设风格; show
    // that preset as the control's placeholder so the user knows what they get.
    let placeholder
    if (
      specification.kind === 'text' &&
      specification.path.length === 3 &&
      specification.path[0] === 'roles' &&
      specification.path[2] === 'persona'
    ) {
      placeholder = personaFor(specification.path[1], meetingStyle(drafts, state))
    }
    return renderControl({
      specification,
      fieldState,
      writable,
      t,
      edit,
      reset,
      options: optionsFor(specification, fieldState),
      placeholder,
    })
  }

  controls.push(h('h4', { key: 'roles-title', style: TITLE_STYLE }, t('rolesTitle')))
  controls.push(h('p', { key: 'roles-hint', style: HINT_STYLE }, t('rolesHint')))
  if (catalog.status === 'loading' && !catalogReady) {
    controls.push(h('p', { key: 'catalog-loading', style: HINT_STYLE }, t('catalogLoading')))
  } else if (catalog.status === 'unavailable' || catalog.status === 'error') {
    controls.push(h('p', { key: 'catalog-unavailable', style: HINT_STYLE }, t('catalogUnavailable')))
  }

  for (const role of ROLES) {
    const key = 'role' + role.charAt(0).toUpperCase() + role.slice(1)
    controls.push(h('h5', { key: 'role-' + role, style: ROLE_STYLE }, t(key)))
    for (const field of ROLE_FIELDS) {
      if (field.key === 'maxTokens' && role !== 'chair') continue
      controls.push(renderField(SPECS.get(keyOf(['roles', role, field.key]))))
    }
  }

  controls.push(h('h4', { key: 'meeting-title', style: TITLE_STYLE }, t('meetingTitle')))
  for (const field of MEETING_FIELDS) {
    controls.push(renderField(SPECS.get(keyOf(['meeting', field.key]))))
  }

  const dirty = Object.keys(drafts).length > 0
  const invalidNow = [...SPECS.values()].some((specification) => readField(specification).invalid)

  if (!dirty && state.value?.meeting?.agentMode === 'auto') {
    controls.push(h('button', { key: 'access', type: 'button', onClick: save,
      style: RESET_STYLE, disabled: !writable }, t('checkAccess')))
  }
  if (notice) controls.push(h('p', { key: 'access-status', role: 'status', style: HINT_STYLE }, notice))
  if (pending) controls.push(h(ConsentDialog, { key: 'consent', plan: pending, t,
    choose: choice => commit(pending, choice) }))

  if (phase === 'failed' && refusal.length > 0) {
    controls.push(h('p', { key: 'save-refusal', role: 'alert', style: HINT_STYLE }, t('saveRefused') + ' ' + refusal))
  }

  return h(
    primitives.SettingsForm,
    {
      labels: labels(t),
      state: {
        available: state.status === 'ready',
        writable,
        dirty,
        invalid: invalidNow,
        saving: phase === 'saving',
        failed: phase === 'failed',
      },
      onSave: save,
      onDiscard: discard,
    },
    controls,
  )
}

/**
 * One leaf: a select when the live directory can supply options, a checkbox for
 * a boolean leaf, otherwise the shared text/number control.
 */
function renderControl(control) {
  const { specification, fieldState, writable, t, edit, reset, options, placeholder } = control
  const id = fieldId(specification.path)

  if (Array.isArray(options) && options.length > 0) {
    return h(
      'div',
      { key: id, style: SELECT_FIELD_STYLE },
      h(
        'div',
        { style: SELECT_HEAD_STYLE },
        h('label', { htmlFor: id, style: FIELD_LABEL_STYLE }, t(specification.label)),
        fieldState.overridden
          ? h(
              'button',
              { type: 'button', style: RESET_STYLE, disabled: !writable, onClick: () => reset(specification) },
              t('reset'),
            )
          : null,
      ),
      h(
        'select',
        {
          id,
          style: SELECT_INPUT_STYLE,
          value: fieldState.text,
          disabled: !writable,
          onChange: (event) => edit(specification, event.target.value),
        },
        options.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
      ),
      specification.hint === undefined ? null : h('p', { style: HINT_STYLE }, t(specification.hint)),
    )
  }

  if (specification.kind === 'boolean') {
    const checked = fieldState.text !== 'false'
    return h(
      'div',
      { key: id, style: BOOLEAN_STYLE },
      h(
        'label',
        { htmlFor: id, style: BOOLEAN_LABEL_STYLE },
        h('input', {
          id,
          type: 'checkbox',
          checked,
          disabled: !writable,
          onChange: (event) => edit(specification, event.target.checked ? 'true' : 'false'),
        }),
        h('span', null, t(specification.label)),
      ),
      fieldState.overridden
        ? h(
            'button',
            { type: 'button', style: RESET_STYLE, disabled: !writable, onClick: () => reset(specification) },
            t('reset'),
          )
        : null,
    )
  }
  return h(primitives.SettingsValueField, {
    key: id,
    id,
    label: t(specification.label),
    hint: specification.hint === undefined ? undefined : t(specification.hint),
    overriddenLabel: t('overridden'),
    resetLabel: t('reset'),
    invalidLabel: t('invalidNumber'),
    numeric: specification.kind === 'number',
    disabled: !writable,
    text: fieldState.text,
    placeholder,
    overridden: fieldState.overridden,
    invalid: fieldState.invalid,
    onEdit: (text) => edit(specification, text),
    onReset: () => reset(specification),
  })
}

/** Services this browser half needs from the client runtime. */
const inject = ['slots', 'locale']

/**
 * Where DSH publishes the live provider/model directory, newest first: the
 * settings controller moved it out of `remote.session` into `remote.models`,
 * so `catalog()` is the current call and `modelCatalog()` the older one.
 */
const CATALOG_ENDPOINTS = [
  ['remote.models', 'catalog'],
  ['remote.session', 'modelCatalog'],
]

/** One remote namespace, through `ctx.get` first and `ctx.remote` second. */
const readRemoteService = (ctx, name) => {
  let service
  try {
    service = typeof ctx.get === 'function' ? ctx.get(name) : undefined
  } catch (_error) {
    service = undefined
  }
  if (service !== undefined) return service
  try {
    return ctx.remote === undefined ? undefined : ctx.remote[name.slice(name.indexOf('.') + 1)]
  } catch (_error) {
    return undefined
  }
}

/**
 * Ask the host for the live provider/model directory.
 *
 * Uses the non-throwing service channel on purpose: neither namespace is in
 * this half's `inject` list, so a deployment that publishes no catalog degrades
 * to free-text controls instead of leaving the whole page unmounted.
 *
 * @returns a promise of the catalog response `{ ok, value: { groups } }`, the
 *   same one the official Subagent card reads.
 */
const modelCatalog = (ctx) => {
  for (const [name, method] of CATALOG_ENDPOINTS) {
    const service = readRemoteService(ctx, name)
    if (service !== undefined && typeof service[method] === 'function') return service[method]()
  }
  const tried = CATALOG_ENDPOINTS.map(([name, method]) => `${name}.${method}`).join(', ')
  throw new Error(`zuhui: no model catalog on this deployment (tried ${tried})`)
}

/**
 * Contribute the configuration page for the `zuhui` row.
 * @param ctx - the browser plugin context.
 */
function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'zuhui: dictionaries')
  ctx.slots.inject('plugins.row.config', () =>
    ctx.slots.register(
      {
        name: 'plugins.row.config',
        key: ROW_KEY,
        locale: NS,
        inject: () => ({
          loadModelCatalog: () => modelCatalog(ctx),
          getAccessForm: () => ctx.get('configForms')?.get('subagent-model-selection-settings'),
        }),
      },
      ZuhuiRowConfig,
    ),
  )
  try {
    const name = 'conversation.chat.markdown.fence'
    ctx.slots.inject(name, () => ctx.slots.register({ name, key: 'zuhui', id: 'zuhui-plugin/speech', locale: NS }, ZuhuiSpeech))
  } catch { /* Older clients keep the original code block. */ }
}

exports.NS = NS
exports.ROW_KEY = ROW_KEY
exports.apply = apply
exports.inject = inject
/** Exposed so scripts/verify-client.mjs can exercise the pure conversion rules. */
exports.__internals = {
  consentPlan,
  commitPlan,
  speechStream,
  buildOps,
  projectField,
  parseDraft,
  formatValue,
  readPath,
  hasPath,
  SPECS,
  modelProviderEntries,
  modelEntries,
  selectOptions,
  renderControl,
  personaFor,
  meetingStyle,
  CLIENT_PERSONAS,
}
