// The input is an append-only snapshot until a retry replaces it. Only commit
// completed JSON strings. Keep the current token and escape state across chunks.
function speechStream() {
  let previous = '',
    quoted = false,
    escaped = false,
    token = '',
    waiting = null
  let key = '',
    rows = [],
    readingKey = false,
    delimiter = ''
  const stack = []
  return (code) => {
    if (!code.startsWith(previous)) {
      previous = token = key = ''
      escaped = quoted = false
      rows = []
      stack.length = 0
      delimiter = ''
      readingKey = false
      waiting = null
    }
    for (let i = previous.length; i < code.length; i++) {
      const ch = code[i]
      if (quoted) {
        token += ch
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') {
          quoted = false
          try {
            waiting = JSON.parse(token)
          } catch {
            waiting = null
          }
        }
      } else if (!/\s/.test(ch)) {
        if (waiting !== null) {
          if (ch === ':') key = waiting
          else rows.push([key, waiting])
          waiting = null
        }
        if (ch === '"') {
          readingKey = delimiter === '{' || (delimiter === ',' && stack.at(-1) === '{')
          quoted = true
          token = ch
        } else {
          if (ch === '{' || ch === '[') stack.push(ch)
          if (ch === '}' || ch === ']') stack.pop()
          delimiter = ch
        }
      }
    }
    previous = code
    let partial = ''
    if (quoted) {
      try {
        partial = JSON.parse(token.replace(/\\(?:u[0-9a-f]{0,3})?$/i, '') + '"')
      } catch {
        /* incomplete escape */
      }
    }
    return { rows, partial: !readingKey && key ? partial || waiting || '' : '', key }
  }
}

const speechTitles = {
  chair: '主持开场',
  answer: '方案初稿',
  review: '评审意见',
  respond: '回应修订',
  summary: '主持总结',
}
const fieldNames = {
  source: '来源',
  excerpt: '摘录',
  claim: '主张',
  limitations: '局限',
  kind: '类别',
  producerCondition: '方案方前提',
  reviewerCondition: '评审方前提',
  stageId: '发言编号',
  baseRevision: '修订前版本',
  revision: '版本',
  lastReviewedRevision: '最近评审版本',
  verdicts: '评审判断',
  producer: '方案导师',
  mentorA: '导师 A',
  mentorB: '导师 B',
  changes: '修改记录',
  alternativeId: '替代方案编号',
  alternativeResponses: '替代方案回应',
  targetId: '目标',
  targetIds: '目标',
  decision: '处置',
  contributionResponse: '补充回应',
  result: '复核结果',
  responseId: '回应编号',
  original: '原观点',
  change: '变化',
  value: '价值',
  uncertainty: '不确定性',
  nextStep: '下一步',
  confidence: '把握程度',
  openQuestions: '待确认',
  anchor: '定位原文',
  replace: '替换为',
  append: '追加段落',
  appendIds: '关联编号',
  text: '内容',
  impact: '影响',
  type: '类型',
  summary: '概要',
  difference: '区别',
  disagreementReason: '分歧原因',
  newEvidence: '新增依据',
  restated: '原问题',
  focusPoints: '讨论焦点',
  risks: '风险',
  answer: '方案正文',
  claims: '主张',
  assumptions: '前提',
  uncertainties: '不确定项',
  targets: '评审目标',
  proposalId: '方案',
  issues: '争点',
  quote: '原文',
  why: '影响与理由',
  severity: '严重度',
  fix: '修改建议',
  alternative: '替代方案',
  contributions: '补充',
  responses: '逐项回应',
  issueId: '问题',
  stance: '态度',
  reason: '理由',
  changeSummary: '修改说明（待核）',
  patches: '拟议补丁',
  revisedAnswer: '拟议修订稿',
  verdict: '判断',
  consensus: '一致意见',
  disagreements: '分歧',
  caveats: '限制',
  discussionHighlights: '关键讨论',
  questionsForUser: '会后补充或裁决',
  evidence: '依据',
  evidenceRefs: '来源',
  innovationClues: '创新线索',
  actions: '下一步',
  verifications: '复核',
  requiredEvidence: '待补证',
  noIssuesReason: '检查范围',
}
const speechTerms = {
  high: '高',
  medium: '中',
  low: '低',
  accept: '接受，尚待核查',
  reject: '反驳',
  needs_evidence: '待补证',
  resolved: '复核通过',
  withdrawn: '撤回',
  partially_resolved: '部分解决',
  agree: '同意',
  partially_agree: '部分同意',
  disagree: '不同意',
  unknown: '尚未判断',
  disagreement: '保留分歧',
}
function speechField(key, value, index) {
  const label = Object.hasOwn(fieldNames, key) ? fieldNames[key] : key
  const nested = value && typeof value === 'object'
  if (nested && !Object.keys(value).length) return null
  const content = nested
    ? Object.entries(value).map(([k, v], i) => speechField(Array.isArray(value) ? String(i + 1) : k, v, i))
    : String(
        ['severity', 'stance', 'result', 'verdict'].includes(key) && Object.hasOwn(speechTerms, value)
          ? speechTerms[value]
          : (value ?? ''),
      )
  const fold = ['patches', 'revisedAnswer', 'evidenceRefs'].includes(key)
  return h(
    fold ? 'details' : 'div',
    { key: index, style: { margin: '0.35em 0', paddingLeft: nested ? '0.7em' : 0 } },
    h(fold ? 'summary' : 'strong', null, label + ' '),
    content,
  )
}

function ZuhuiSpeech({ code = '', streaming = false, meta = '', children, t }) {
  const parser = react.useRef(null)
  const committed = react.useRef({ rows: null, nodes: [] })
  const [view, setView] = react.useState(null)
  const latest = react.useRef(code)
  latest.current = code
  react.useEffect(() => {
    if (!streaming) return
    const tick = () => {
      if (!parser.current) parser.current = speechStream()
      if (parser.current.last === latest.current) return
      parser.current.last = latest.current
      const snapshot = parser.current(latest.current)
      if (committed.current.rows !== snapshot.rows) committed.current = { rows: snapshot.rows, nodes: [] }
      const { nodes } = committed.current
      while (nodes.length < snapshot.rows.length) {
        const [k, v] = snapshot.rows[nodes.length]
        nodes.push(speechField(k, v, nodes.length))
      }
      setView({ ...snapshot, source: latest.current, nodes: nodes.slice() })
    }
    tick()
    const timer = setInterval(tick, 80)
    return () => clearInterval(timer)
  }, [streaming])
  const stage = String(meta || '')
    .trim()
    .split(/\s+/)[0]
  if (typeof code !== 'string') return children
  const label = (k, fallback) => t?.(k) || fallback
  let body
  if (streaming) {
    body =
      view && code.startsWith(view.source)
        ? [view.nodes, view.partial ? speechField(view.key, view.partial, 'live') : null]
        : null
  } else {
    try {
      const data = JSON.parse(code)
      if (!data || Array.isArray(data) || typeof data !== 'object' || !Object.keys(data).length) throw Error()
      const inferred =
        stage ||
        ('targets' in data
          ? 'review'
          : 'answer' in data
            ? 'answer'
            : 'restated' in data
              ? 'chair'
              : 'verdict' in data
                ? 'summary'
                : 'respond')
      const fields = {
        chair: ['restated'],
        answer: ['answer'],
        review: ['targets'],
        respond: ['responses', 'alternativeResponses', 'contributionResponse'],
        summary: ['verdict'],
      }
      if (!fields[inferred]?.some((k) => data[k]?.length)) throw Error()
      const entries = Object.entries(data)
      entries.sort(([a], [b]) => Number(fields[inferred].includes(b)) - Number(fields[inferred].includes(a)))
      body = entries.map(([k, v], i) => speechField(k, v, i))
    } catch {
      body = h('div', null, label('speechIncomplete', '内容可能不完整'), children ?? h('pre', null, code))
    }
  }
  return h(
    'section',
    { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.65 } },
    h(
      'strong',
      null,
      (Object.hasOwn(speechTitles, stage) ? speechTitles[stage] : '组会发言') +
        (streaming ? ' · ' + label('speechLive', '正在发言，内容未完成') : ''),
    ),
    body,
    h('details', null, h('summary', null, label('speechRaw', '查看原始数据')), h('pre', null, code)),
    h(
      'button',
      { type: 'button', onClick: () => navigator.clipboard?.writeText(code) },
      label('speechCopy', '复制发言'),
    ),
  )
}
