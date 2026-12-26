const db = require('../db/db');
const realtime = require('../services/realtime');
const workspace = require('./workspace');
const approvals = require('./approvals');

const DEFAULT_ROUTINES = [
  {
    slug: 'morning-digest',
    title: 'Morning Science & Dharma Digest',
    category: 'News',
    scheduleType: 'daily',
    scheduleExpr: 'Daily 7:30 AM',
    intervalMinutes: 1440,
    botId: 'researcher',
    skillSlug: 'dharma-science',
    prompt: 'Create a brief Morning Spirituality & Science R&D Digest combining one Knowledge Vault principle and one neuroscience or physics insight. Save it to workspace file `reports/morning-digest.md`.',
    enabled: false
  },
  {
    slug: 'breathwork-cue',
    title: 'Deep Focus Breathwork Cue',
    category: 'Productivity',
    scheduleType: 'daily',
    scheduleExpr: 'Weekdays 9:00 AM',
    intervalMinutes: 1440,
    botId: 'dharma',
    skillSlug: 'daily-brief',
    prompt: 'Guide a 10-minute 4s-inhale / 6s-exhale nasal breathwork and deep focus checklist tailored to my saved memory.',
    enabled: false
  },
  {
    slug: 'neuro-watch',
    title: 'Neuroscience & R&D Watch',
    category: 'Research',
    scheduleType: 'weekly',
    scheduleExpr: 'Every 3 days',
    intervalMinutes: 4320,
    botId: 'researcher',
    skillSlug: 'deep-research',
    prompt: 'Search Wikipedia and the Knowledge Vault for meditation, attention, and vagus nerve research updates and update `reports/rnd-watch.md`.',
    enabled: false
  }
];

function computeNextRunTs(intervalMinutes, enabled = true, fromTs = Date.now()) {
  if (!enabled) return 0;
  const mins = Math.max(5, Number(intervalMinutes || 1440));
  return fromTs + mins * 60 * 1000;
}

async function ensureRoutines(userId) {
  if (!userId) return [];
  const existing = await db.getAgentRoutines(userId);
  if (existing.length > 0) return existing;
  for (const def of DEFAULT_ROUTINES) {
    await db.upsertAgentRoutine({
      id: `rt-${userId}-${def.slug}`,
      userId,
      title: def.title,
      category: def.category,
      scheduleType: def.scheduleType,
      scheduleExpr: def.scheduleExpr,
      intervalMinutes: def.intervalMinutes,
      prompt: def.prompt,
      botId: def.botId,
      skillSlug: def.skillSlug,
      enabled: def.enabled,
      nextRunTs: computeNextRunTs(def.intervalMinutes, def.enabled)
    });
  }
  return db.getAgentRoutines(userId);
}

async function saveRoutine(userId, payload = {}) {
  if (!userId) throw new Error('Authentication required.');
  const title = String(payload.title || '').trim().slice(0, 80);
  const prompt = String(payload.prompt || '').trim();
  if (!title || !prompt) throw new Error('Routine title and prompt are required.');

  const scheduleType = String(payload.scheduleType || 'daily').trim();
  let intervalMinutes = Number(payload.intervalMinutes || 0);
  if (!intervalMinutes) {
    if (scheduleType === 'hourly') intervalMinutes = 60;
    else if (scheduleType === 'weekly') intervalMinutes = 10080;
    else if (scheduleType === 'manual') intervalMinutes = 0;
    else intervalMinutes = 1440;
  }
  const enabled = payload.enabled !== false;
  const id = String(payload.id || `rt-${userId}-${Date.now()}`);
  const nextRunTs = scheduleType === 'manual' ? 0 : computeNextRunTs(intervalMinutes || 1440, enabled);

  return db.upsertAgentRoutine({
    id,
    userId,
    title,
    category: String(payload.category || 'Research').trim(),
    scheduleType,
    scheduleExpr: String(payload.scheduleExpr || (intervalMinutes ? `Every ${intervalMinutes}m` : 'Manual')).trim(),
    intervalMinutes,
    prompt,
    botId: String(payload.botId || 'coordinator').trim(),
    skillSlug: String(payload.skillSlug || '').trim(),
    enabled,
    nextRunTs
  });
}

async function toggleRoutine(userId, routineId, enabled) {
  const list = await ensureRoutines(userId);
  const target = list.find((r) => r.id === routineId);
  if (!target) throw new Error('Routine not found.');
  const nextRunTs = target.scheduleType === 'manual'
    ? 0
    : computeNextRunTs(target.intervalMinutes, Boolean(enabled));
  return db.upsertAgentRoutine({
    ...target,
    userId,
    enabled: Boolean(enabled),
    nextRunTs
  });
}

const runningRoutineIds = new Set();

async function executeRoutine(routine, { manualTrigger = false } = {}) {
  const spiciAgent = require('./spiciAgent');
  if (!manualTrigger && !routine.enabled) {
    return null;
  }
  if (runningRoutineIds.has(routine.id)) {
    return null;
  }
  runningRoutineIds.add(routine.id);
  const runId = 'run-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
  const startedTs = Date.now();
  const user = await db.findByUuid(routine.userId);
  if (!user) {
    runningRoutineIds.delete(routine.id);
    return null;
  }

  await approvals.logAgentEvent({
    userId: routine.userId,
    sessionId: `routine-${routine.id}`,
    botId: routine.botId || 'coordinator',
    action: `routine_start:${routine.title}`,
    tier: approvals.PERMISSION_LEVELS.L4,
    status: 'running',
    detail: { routineId: routine.id, manualTrigger }
  });

  await db.addRoutineRun({
    id: runId,
    routineId: routine.id,
    userId: routine.userId,
    status: 'running',
    summary: `Running "${routine.title}"...`,
    startedTs
  });

  try {
    const res = await spiciAgent.runSpiciAgent({
      user,
      sessionId: `routine-${routine.id}`,
      message: routine.prompt,
      botId: routine.botId || 'coordinator',
      skillSlug: routine.skillSlug || '',
      modelMode: 'auto',
      tempMode: false,
      approvalMode: true
    });

    const finishedTs = Date.now();
    const outputText = String((res && res.reply) || '').trim();
    const summary = outputText.split('\n')[0].slice(0, 160) || 'Completed';

    // Save routine report to persistent workspace
    const slug = routine.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'routine';
    await workspace.writeFile(routine.userId, {
      filePath: `reports/routine-${slug}.md`,
      content: `# ${routine.title}\n_Last Run: ${new Date(finishedTs).toISOString()}_\n\n${outputText}\n`,
      summary: `${routine.title} output`,
      updatedByBot: routine.botId || 'coordinator'
    });

    await db.addRoutineRun({
      id: runId,
      routineId: routine.id,
      userId: routine.userId,
      status: 'completed',
      summary,
      outputText,
      sessionId: res && res.session ? res.session.id : '',
      startedTs,
      finishedTs
    });

    const nextRunTs = routine.scheduleType === 'manual'
      ? 0
      : computeNextRunTs(routine.intervalMinutes, routine.enabled, finishedTs);

    await db.updateRoutineRunState({
      id: routine.id,
      userId: routine.userId,
      nextRunTs,
      lastRunTs: finishedTs,
      lastStatus: 'completed',
      lastOutput: outputText
    });

    await approvals.logAgentEvent({
      userId: routine.userId,
      sessionId: `routine-${routine.id}`,
      botId: routine.botId || 'coordinator',
      action: `routine_completed:${routine.title}`,
      tier: approvals.PERMISSION_LEVELS.L4,
      status: 'completed',
      detail: { routineId: routine.id, runId, summary }
    });

    realtime.broadcast('sync', {
      event: 'routine_completed',
      routineId: routine.id,
      status: 'completed'
    });

    runningRoutineIds.delete(routine.id);
    return { runId, status: 'completed', outputText, summary };
  } catch (err) {
    runningRoutineIds.delete(routine.id);
    const finishedTs = Date.now();
    await db.addRoutineRun({
      id: runId,
      routineId: routine.id,
      userId: routine.userId,
      status: 'failed',
      summary: err.message || 'Routine failed',
      outputText: '',
      startedTs,
      finishedTs
    });
    await db.updateRoutineRunState({
      id: routine.id,
      userId: routine.userId,
      nextRunTs: computeNextRunTs(routine.intervalMinutes, routine.enabled, finishedTs),
      lastRunTs: finishedTs,
      lastStatus: 'failed',
      lastOutput: err.message || 'Routine execution failed'
    });
    await approvals.logAgentEvent({
      userId: routine.userId,
      sessionId: `routine-${routine.id}`,
      botId: routine.botId || 'coordinator',
      action: `routine_failed:${routine.title}`,
      tier: approvals.PERMISSION_LEVELS.L4,
      status: 'failed',
      detail: { routineId: routine.id, runId, error: err.message }
    });
    return { runId, status: 'failed', error: err.message };
  }
}

async function runRoutineNow(userId, routineId) {
  const list = await ensureRoutines(userId);
  const target = list.find((r) => r.id === routineId);
  if (!target) throw new Error('Routine not found.');
  return executeRoutine({ ...target, userId }, { manualTrigger: true });
}

let schedulerTimer = null;
let ticking = false;

function startScheduler(pollMs = 30000) {
  if (process.env.NODE_ENV === 'test' || schedulerTimer) return;
  schedulerTimer = setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try {
      const due = await db.getDueRoutines(Date.now());
      for (const r of due) {
        await executeRoutine(r);
      }
    } catch (err) {
      console.error('[SpiciRoutines] Scheduler tick error:', err.message);
    } finally {
      ticking = false;
    }
  }, pollMs);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
}

function stopScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

module.exports = {
  DEFAULT_ROUTINES,
  ensureRoutines,
  saveRoutine,
  toggleRoutine,
  runRoutineNow,
  startScheduler,
  stopScheduler
};
