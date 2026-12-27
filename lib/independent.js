import { homedir } from 'node:os';
import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
// Only successful in-process stages may publish a durable binding.
const targets = new WeakMap();
const latest = new WeakMap();
const busy = new WeakMap();
const writes = new Map();
function bounded(n) {
    return Number.isSafeInteger(n) ? Math.max(1, Math.min(100, n)) : 20;
}
async function stored(parent, file, limit) {
    let data;
    try {
        data = JSON.parse(await readFile(file, 'utf8'));
    }
    catch (e) {
        if (e.code === 'ENOENT' || e instanceof SyntaxError)
            return [];
        throw e;
    }
    if (!data || data.parentId !== parent.id || data.cwd !== parent.session.header.cwd)
        return [];
    const rows = data.version === 1
        ? [{ meetingId: data.meetingId, stages: data.stages }]
        : data.version === 2
            ? data.meetings
            : null;
    if (!Array.isArray(rows))
        return [];
    return rows
        .filter((r) => r && typeof r.meetingId === 'string' && Array.isArray(r.stages))
        .slice(0, bounded(limit));
}
async function remember(parent, dir, item, limit) {
    const file = join(dir, parent.id + '.json');
    // Concurrent meetings share a parent. Serialize the read/merge/rename in this process.
    const prev = writes.get(file) ?? Promise.resolve();
    const next = prev.then(async () => {
        const tmp = file + '.' + randomUUID() + '.tmp';
        try {
            await mkdir(dir, { recursive: true, mode: 0o700 });
            const prior = await stored(parent, file, limit);
            const meetings = [item, ...prior.filter((r) => r.meetingId !== item.meetingId)].slice(0, bounded(limit));
            await writeFile(tmp, JSON.stringify({ version: 2, parentId: parent.id, cwd: parent.session.header.cwd, meetings }), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
            await rename(tmp, file);
        }
        catch {
            await unlink(tmp).catch(() => { });
            console.warn('[zuhui] 保存追问索引失败，本场仅支持当前会话追问');
        }
    });
    writes.set(file, next);
    try {
        await next;
    }
    finally {
        if (writes.get(file) === next)
            writes.delete(file);
    }
}
export async function finishIndependent(parent, record, limit = 20) {
    if (record.executionStatus !== 'completed')
        return;
    const stages = new Map();
    for (const row of record.stages) {
        const t = targets.get(row);
        if (row.ok && t)
            stages.set(row.stageId, t);
    }
    if (!stages.size)
        return;
    latest.set(parent.session, { meetingId: record.meetingId, stages });
    const dir = stateDirectory(parent);
    if (!dir)
        return;
    const rows = Array.from(stages, ([stageId, t]) => ({
        stageId,
        label: t.label,
        childId: t.childId,
        createdAt: t.createdAt,
        provider: t.agentOptions.provider,
        model: t.agentOptions.model,
        ...(t.agentOptions.reasoningEffort ? { reasoningEffort: t.agentOptions.reasoningEffort } : {}),
        ...(t.agentOptions.maxTokens ? { maxTokens: t.agentOptions.maxTokens } : {}),
        ...(t.agentPreset ? { agentPreset: t.agentPreset } : {}),
    }));
    await remember(parent, dir, { meetingId: record.meetingId, stages: rows }, limit);
}
// Select once, before dispatch. Never retry a denied or failed independent call via native activation.
export async function startCompatible(ctx, spec, service, row, mode = 'native') {
    if (mode === 'native' || spec.provider !== 'spawn')
        return service.startActivation(spec);
    if (mode !== 'auto')
        throw Error('未知组会运行方式');
    // 0.2.2 has native scheduling but no capacity query or route settings.
    if (service.capacityOf === undefined &&
        !spec.parent.ctx.get('subagentModelSelection') &&
        typeof service.resolveMaxDepth === 'function' &&
        typeof service.rootOf === 'function' &&
        typeof service.startActivation === 'function')
        return service.startActivation(spec);
    return startIndependent(ctx, { ...spec, service, row });
}
// Never put plugin-only events in the DSH log. Unknown required events break history replay.
function stateDirectory(parent) {
    const dir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'zuhui-state');
    const cwd = parent.session.header.cwd;
    if (!dir ||
        !isAbsolute(dir) ||
        !cwd ||
        !isAbsolute(cwd) ||
        typeof parent.id !== 'string' ||
        !/^[a-z0-9_-]{1,128}$/i.test(parent.id) ||
        parent.id !== parent.session.header.id)
        return;
    const rel = relative(cwd, dir);
    if (!isAbsolute(rel) && !rel.startsWith('..' + sep))
        return;
    return dir;
}
async function ownEvents(session) {
    if (typeof session.readEvents !== 'function' || typeof session.isOwnSeq !== 'function')
        return [];
    const events = await session.readEvents();
    return events.filter((e) => session.isOwnSeq(e.seq));
}
// Only restore our own parent log. Never read routing information from project files or tool arguments.
async function history(parent, limit) {
    const dir = stateDirectory(parent);
    const active = latest.get(parent.session);
    if (!dir)
        return active ? [active] : [];
    const file = join(dir, parent.id + '.json');
    await writes.get(file);
    const entries = await stored(parent, file, limit);
    const events = await ownEvents(parent.session);
    const catalog = new Map();
    for (const e of events)
        if (e.type === 'subagent/catalog' && e.data.version === 1 && e.data.mode === 'one-shot')
            catalog.set(e.data.childId, e.data);
    const valid = entries.filter((data) => data.stages.length > 0 &&
        data.stages.every((s) => {
            const row = catalog.get(s?.childId);
            return (row && row.childCreatedAt === s.createdAt && row.label === s.label && typeof s.stageId === 'string');
        }));
    return [
        ...(active ? [active] : []),
        ...valid.filter((r) => r.meetingId !== active?.meetingId).map((r) => restore(r)),
    ].slice(0, bounded(limit));
}
export async function listIndependent(parent, limit = 20) {
    return (await history(parent, limit)).map((m) => ({
        meetingId: m.meetingId,
        stages: Array.from(m.stages, ([stageId, t]) => ({ stageId, role: t.label })),
    }));
}
function restore(data) {
    const stages = new Map();
    for (const item of data.stages) {
        const { stageId, label, childId, createdAt, provider, model, agentPreset, reasoningEffort, maxTokens } = item;
        if (![stageId, label, childId, provider, model].every((v) => typeof v === 'string' && v.length > 0) ||
            !Number.isSafeInteger(createdAt) ||
            stages.has(stageId))
            throw Error('组会记录与主会话目录不符');
        const agentOptions = {
            provider,
            model,
            ...(typeof reasoningEffort === 'string' ? { reasoningEffort } : {}),
            ...(Number.isSafeInteger(maxTokens) && maxTokens > 0 ? { maxTokens } : {}),
        };
        stages.set(stageId, {
            childId,
            label,
            createdAt,
            agentOptions,
            agentPreset: typeof agentPreset === 'string' ? agentPreset : undefined,
        });
    }
    return { meetingId: data.meetingId, stages };
}
async function checkRestoredChild(session, spec, provider, model) {
    const events = await ownEvents(session);
    const descriptor = events.find((e) => e.type === 'subagent/descriptor')?.data;
    const route = events.findLast((e) => e.type === 'model/selection')?.data;
    if (descriptor?.version !== 3 ||
        descriptor.mode !== 'one-shot' ||
        descriptor.provider !== 'spawn' ||
        descriptor.label !== spec.label ||
        route?.provider !== provider ||
        route?.model !== model ||
        (spec.agentPreset && session.header.agentPreset !== spec.agentPreset))
        throw Error('追问目标与原发言身份或模型不符');
}
// DSH exposes a snapshot, not a slot reservation for independent sessions.
// Account for our siblings synchronously and sample the native pool on every admission.
async function reserve(parent, service, signal) {
    const key = parent.session;
    for (;;) {
        signal.throwIfAborted();
        const depth = service?.resolveMaxDepth?.();
        const cap = service?.capacityOf?.(parent);
        if (!Number.isSafeInteger(depth) ||
            depth < 1 ||
            service.rootOf(parent)?.id !== parent.id ||
            !Number.isSafeInteger(cap?.running) ||
            cap.running < 0 ||
            !Number.isSafeInteger(cap.limit) ||
            cap.limit < 1)
            throw Error('无法确认宿主委派权限或并发上限');
        const count = busy.get(key) ?? 0;
        if (count + cap.running < cap.limit) {
            busy.set(key, count + 1);
            return () => {
                const n = busy.get(key) - 1;
                if (n)
                    busy.set(key, n);
                else
                    busy.delete(key);
            };
        }
        await delay(75, undefined, { signal });
    }
}
function authorize(parent, provider, model) {
    const current = parent.model.current() ?? parent.options;
    const mode = parent.ctx.get('sandboxPolicy')?.overrideOf(parent.session);
    if (!['read-only', 'workspace-write', 'danger-full-access'].includes(mode))
        throw Error('组会无法确认父会话权限');
    if (!provider || !model)
        throw Error('组会模型未配置');
    const routes = parent.ctx.get('subagentModelSelection')?.allowedRoutes();
    if (routes === undefined && provider === current.provider && model === current.model)
        return;
    if (!routes?.some((r) => r.provider === provider && r.model === model))
        throw Error('所选组会模型未获宿主授权');
}
export async function askIndependent(ctx, exec, args, policies, limit = 20) {
    const parent = exec.agent;
    const live = latest.get(parent.session);
    const entries = await history(parent, limit);
    const meeting = args.meetingId ? entries.find((m) => m.meetingId === args.meetingId) : entries[0];
    const question = typeof args.question === 'string' ? args.question.trim() : '';
    if (!meeting ||
        !question ||
        question.length > 4000 ||
        (args.meetingId && args.meetingId !== meeting.meetingId))
        throw Error('请在原主会话中使用 zuhui_history 核对会议编号，并提供简短问题');
    const entry = [...meeting.stages]
        .reverse()
        .find(([id, t]) => t.label === args.role && (!args.stageId || id === args.stageId));
    if (!entry)
        throw Error('未找到本次组会的对应发言');
    const [stageId, target] = entry;
    const { childId } = target;
    if (policies.has(childId))
        throw Error('该导师正在回复');
    const timeout = AbortSignal.timeout(180000);
    const signal = exec.signal ? AbortSignal.any([timeout, exec.signal]) : timeout;
    policies.set(childId, 'ask');
    try {
        const run = await startIndependent(ctx, {
            ...target,
            parent,
            provider: 'spawn',
            signal,
            resume: true,
            restored: meeting !== live,
            prompt: [
                {
                    type: 'text',
                    text: '会后追问。仅根据本会话已有材料用自然语言简短回答，禁止工具、委派和写入。问题：' + question,
                },
            ],
        });
        try {
            signal.throwIfAborted();
            const result = await new Promise((resolve, reject) => {
                const cancel = () => reject(signal.reason);
                signal.addEventListener('abort', cancel, { once: true });
                run.result.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
            });
            const answer = result.output
                .filter((b) => b.type === 'text')
                .map((b) => b.text)
                .join('\n')
                .trim();
            if (result.stopReason !== 'completed' || !answer)
                throw Error('导师未完成回答');
            return { meetingId: meeting.meetingId, stageId, role: target.label, answer };
        }
        finally {
            await run.dispose();
        }
    }
    finally {
        policies.delete(childId);
    }
}
export async function startIndependent(ctx, spec) {
    const { parent, childId, label, signal, prompt } = spec;
    const agents = parent.ctx.get('agents') ?? ctx.get('agents');
    const header = parent.session.header;
    const current = parent.model.current() ?? parent.options;
    const provider = spec.agentOptions?.provider ?? current.provider;
    const model = spec.agentOptions?.model ?? current.model;
    const depth = (header.delegationDepth ?? 0) + 1;
    const presets = parent.ctx.get('agentPresets');
    const preset = spec.agentPreset ?? presets?.composedPreset(parent.ctx);
    const cwd = header.cwd;
    if (spec.provider !== 'spawn' ||
        depth !== 1 ||
        !cwd ||
        !agents?.create ||
        !parent.id ||
        header.id !== parent.id ||
        !isAbsolute(cwd) ||
        (spec.resume && !agents.resume))
        throw Error('无法确认组会实验环境或会话身份');
    const agentOptions = { ...spec.agentOptions, provider, model, subagentDepth: depth };
    const observe = { output: [], stopReason: 'incomplete', diagnostic: '' };
    const service = spec.service ?? parent.ctx.get('subagents') ?? ctx.subagents;
    const release = await reserve(parent, service, signal);
    let handle, disposed;
    let off;
    const dispose = () => (disposed ??= (async () => {
        signal.removeEventListener('abort', cancel);
        try {
            off?.();
        }
        finally {
            try {
                await handle?.dispose();
            }
            finally {
                release();
            }
        }
    })());
    const cancel = () => {
        void dispose().catch(() => { });
    };
    try {
        if ((await parent.ctx.get('workingDirectory')?.ensure(parent, signal)) !== cwd)
            throw Error('工作目录与授权范围不一致');
        authorize(parent, provider, model);
        signal.throwIfAborted();
        const llm = parent.ctx.get('llm');
        if (typeof llm?.resolveCallConfig !== 'function')
            throw Error('缺少模型配置校验接口');
        await llm.resolveCallConfig({ provider, model, reasoningEffort: agentOptions.reasoningEffort }, signal);
        signal.throwIfAborted();
        off = ctx.on('session/event', (session, event) => {
            if (session.header?.id !== childId)
                return;
            if (event.type === 'assistant/message')
                observe.output = event.data.message.content;
            if (event.type === 'turn/end') {
                observe.stopReason = event.data.reason.kind;
                if (observe.stopReason !== 'completed')
                    observe.diagnostic = 'isolated turn ' + observe.stopReason;
            }
        });
        const setup = async (childCtx, child) => {
            const session = child.session;
            const meta = session.header;
            if (child.id !== childId ||
                meta.parentSession !== header.id ||
                meta.id !== childId ||
                meta.cwd !== cwd ||
                meta.origin !== 'subagent' ||
                meta.delegationDepth !== depth ||
                (spec.resume && meta.createdAt !== spec.createdAt))
                throw Error('组会子会话身份不符');
            if (spec.restored)
                await checkRestoredChild(session, spec, provider, model);
            if (!spec.resume) {
                if (spec.agentPreset) {
                    await childCtx.get('agentPresets').mount(childCtx, spec.agentPreset);
                    session.append('agent-preset/selected', { agentPreset: spec.agentPreset });
                }
                session.append('subagent/descriptor', { version: 3, mode: 'one-shot', provider: 'spawn', label });
                session.append('model/selection', { provider, model });
            }
            session.append('sandbox/mode', { mode: 'read-only', source: 'delegation' });
            session.append('approval/policy', { policy: 'never', source: 'delegation' });
            await childCtx.get('workingDirectory').set(child, cwd, signal);
            if (!spec.agentPreset)
                childCtx.get('agentPresets')?.composeFrom(childCtx, parent.ctx);
        };
        const options = { signal, agentOptions, setup };
        handle = spec.resume
            ? await agents.resume({ ...options, resumeSessionId: childId })
            : await agents.create({
                ...options,
                sessionId: childId,
                meta: {
                    cwd,
                    parentSession: header.id,
                    origin: 'subagent',
                    delegationDepth: depth,
                    ...(preset ? { agentPreset: preset } : {}),
                },
            });
        const child = handle.agent;
        signal.throwIfAborted();
        authorize(parent, provider, model);
        const createdAt = child.session.header.createdAt;
        if (!spec.resume) {
            parent.session.append('subagent/catalog', {
                version: 1,
                mode: 'one-shot',
                childId,
                childCreatedAt: createdAt,
                label,
            });
        }
        signal.addEventListener('abort', cancel, { once: true });
        child.followup({
            id: randomUUID(),
            role: 'user',
            content: prompt,
            source: { kind: 'agent-message', form: 'relay', senderSessionId: header.id },
        });
        const result = (async () => {
            await child.whenIdle();
            signal.throwIfAborted();
            await child.ctx.get('sessions')?.flush(child.session);
            if (spec.row && observe.stopReason === 'completed')
                targets.set(spec.row, { childId, label, createdAt, agentOptions, agentPreset: spec.agentPreset });
            return observe;
        })();
        result.catch(() => { });
        return { childId, result, dispose };
    }
    catch (err) {
        await dispose();
        throw err;
    }
}
