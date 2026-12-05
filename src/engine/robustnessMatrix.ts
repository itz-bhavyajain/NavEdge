import type { MonitoringLevel } from './degradationLadder';

export type MatrixLighting = 'Normal' | 'Dusk' | 'Dark' | 'Backlit' | 'Glare';
export type MatrixEyewear = 'None' | 'Glasses';
export type MatrixTaskId =
  | 'normal_blinks_20'
  | 'eyes_closed_2_5s'
  | 'yawn_3'
  | 'look_away_5s'
  | 'hand_yawn_3';

export interface MatrixTaskSpec {
  id: MatrixTaskId;
  label: string;
  prompt: string;
  durationSec: number;
  expectsAlert: boolean;
}

export const MATRIX_TASKS: MatrixTaskSpec[] = [
  {
    id: 'normal_blinks_20',
    label: 'Normal blinks ×20',
    prompt: 'Blink naturally 20 times (~15 s) — false alerts must stay 0',
    durationSec: 15,
    expectsAlert: false,
  },
  {
    id: 'eyes_closed_2_5s',
    label: 'Eyes closed 2.5 s',
    prompt: 'Close both eyes continuously for 2.5 s',
    durationSec: 5,
    expectsAlert: true,
  },
  {
    id: 'yawn_3',
    label: 'Yawn ×3',
    prompt: 'Perform 3 natural yawns (alert expected by 2nd+ yawn)',
    durationSec: 12,
    expectsAlert: true,
  },
  {
    id: 'look_away_5s',
    label: 'Look away 5 s',
    prompt: 'Turn head away (>25°) for 5 s',
    durationSec: 8,
    expectsAlert: true,
  },
  {
    id: 'hand_yawn_3',
    label: 'Hand-over-mouth yawn ×3',
    prompt: 'Cover mouth with hand while yawning 3 times',
    durationSec: 12,
    expectsAlert: true,
  },
];

export interface MatrixTrialSample {
  passed: boolean;
  falseAlerts: number;
  timeToAlertMs: number | null;
  faceFoundPct: number;
  avgFps: number;
  avgLatencyMs: number;
  levelCounts: Partial<Record<MonitoringLevel, number>>;
}

export interface MatrixCellResult {
  conditionKey: string; // e.g. "Dark__Glasses"
  lighting: MatrixLighting;
  eyewear: MatrixEyewear;
  taskId: MatrixTaskId;
  trials: number;
  passRatePct: number;
  falseAlerts: number;
  medianTimeToAlertMs: number | null;
  faceFoundPct: number;
  avgFps: number;
  avgLatencyMs: number;
  levelDist: Partial<Record<MonitoringLevel, number>>;
  recordedAt: number;
}

export interface RobustnessMatrixSummary {
  cells: Record<string, MatrixCellResult>; // key: `${lighting}__${eyewear}__${taskId}`
  weakestSummary: string;
  knownLimits: string[];
  lastUpdatedAt: number | null;
}

const STORAGE_KEY = 'navedge_robustness_matrix_v1';

export function computeMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export function aggregateMatrixCell(
  lighting: MatrixLighting,
  eyewear: MatrixEyewear,
  taskId: MatrixTaskId,
  trials: readonly MatrixTrialSample[],
): MatrixCellResult {
  const n = trials.length;
  if (n === 0) {
    return {
      conditionKey: `${lighting}__${eyewear}`,
      lighting,
      eyewear,
      taskId,
      trials: 0,
      passRatePct: 0,
      falseAlerts: 0,
      medianTimeToAlertMs: null,
      faceFoundPct: 0,
      avgFps: 0,
      avgLatencyMs: 0,
      levelDist: {},
      recordedAt: Date.now(),
    };
  }

  const passedCount = trials.filter((t) => t.passed).length;
  const falseAlerts = trials.reduce((acc, t) => acc + t.falseAlerts, 0);
  const alertTimes = trials
    .map((t) => t.timeToAlertMs)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const levelTotals: Partial<Record<MonitoringLevel, number>> = {};
  let totalLevelTicks = 0;
  for (const t of trials) {
    for (const [lvl, count] of Object.entries(t.levelCounts) as Array<[MonitoringLevel, number]>) {
      levelTotals[lvl] = (levelTotals[lvl] ?? 0) + count;
      totalLevelTicks += count;
    }
  }
  const levelDist: Partial<Record<MonitoringLevel, number>> = {};
  if (totalLevelTicks > 0) {
    for (const [lvl, count] of Object.entries(levelTotals) as Array<[MonitoringLevel, number]>) {
      levelDist[lvl] = Math.round((count / totalLevelTicks) * 100);
    }
  }

  return {
    conditionKey: `${lighting}__${eyewear}`,
    lighting,
    eyewear,
    taskId,
    trials: n,
    passRatePct: Math.round((passedCount / n) * 100),
    falseAlerts,
    medianTimeToAlertMs: computeMedian(alertTimes),
    faceFoundPct: Math.round(trials.reduce((a, t) => a + t.faceFoundPct, 0) / n),
    avgFps: Number((trials.reduce((a, t) => a + t.avgFps, 0) / n).toFixed(1)),
    avgLatencyMs: Number((trials.reduce((a, t) => a + t.avgLatencyMs, 0) / n).toFixed(1)),
    levelDist,
    recordedAt: Date.now(),
  };
}

export function generateKnownLimits(cells: readonly MatrixCellResult[]): {
  weakestSummary: string;
  knownLimits: string[];
} {
  if (cells.length === 0) {
    return {
      weakestSummary: 'No Robustness Matrix runs recorded on this device yet.',
      knownLimits: [
        'Run the Robustness Matrix in /admin to measure actual pass rates per lighting & eyewear.',
      ],
    };
  }

  const sorted = [...cells].sort((a, b) => a.passRatePct - b.passRatePct);
  const weakest = sorted[0]!;
  const taskSpec = MATRIX_TASKS.find((t) => t.id === weakest.taskId);
  const taskLabel = taskSpec?.label ?? weakest.taskId;
  const weakestSummary = `Weakest measured cell: ${taskLabel} in ${weakest.lighting} (${weakest.eyewear}) — ${weakest.passRatePct}% pass rate, ${weakest.faceFoundPct}% face-found`;

  const knownLimits = sorted
    .filter((c) => c.passRatePct < 85 || c.falseAlerts > 0)
    .slice(0, 4)
    .map((c) => {
      const label = MATRIX_TASKS.find((t) => t.id === c.taskId)?.label ?? c.taskId;
      const irNote =
        c.lighting === 'Dark' || c.lighting === 'Glare' || c.lighting === 'Backlit'
          ? ' — 940 nm IR camera recommended [PROPOSED]'
          : '';
      return `${label} (${c.lighting}, ${c.eyewear}): ${c.passRatePct}% pass, ${c.falseAlerts} false alerts${irNote}`;
    });

  if (knownLimits.length === 0) {
    knownLimits.push(
      'All measured cells >= 85% pass rate with 0 false alerts on this device; total darkness still requires 940 nm IR illumination [PROPOSED].',
    );
  }

  return { weakestSummary, knownLimits };
}

export function loadRobustnessMatrix(): RobustnessMatrixSummary {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { cells: {}, ...generateKnownLimits([]), lastUpdatedAt: null };
    }
    const parsed = JSON.parse(raw) as RobustnessMatrixSummary;
    const list = Object.values(parsed.cells ?? {});
    return {
      cells: parsed.cells ?? {},
      ...generateKnownLimits(list),
      lastUpdatedAt: parsed.lastUpdatedAt ?? null,
    };
  } catch {
    return { cells: {}, ...generateKnownLimits([]), lastUpdatedAt: null };
  }
}

export function saveRobustnessMatrixCell(cell: MatrixCellResult): RobustnessMatrixSummary {
  const current = loadRobustnessMatrix();
  const key = `${cell.lighting}__${cell.eyewear}__${cell.taskId}`;
  const nextCells = { ...current.cells, [key]: cell };
  const summary: RobustnessMatrixSummary = {
    cells: nextCells,
    ...generateKnownLimits(Object.values(nextCells)),
    lastUpdatedAt: Date.now(),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(summary));
  } catch {
    // Ignore storage quota errors
  }
  return summary;
}

export function exportMatrixCsv(summary: RobustnessMatrixSummary): string {
  const header = [
    'Lighting',
    'Eyewear',
    'Task',
    'Trials',
    'PassRatePct',
    'FalseAlerts',
    'MedianTimeToAlertMs',
    'FaceFoundPct',
    'AvgFps',
    'AvgLatencyMs',
  ].join(',');
  const rows = Object.values(summary.cells).map((c) =>
    [
      c.lighting,
      c.eyewear,
      c.taskId,
      c.trials,
      c.passRatePct,
      c.falseAlerts,
      c.medianTimeToAlertMs ?? '',
      c.faceFoundPct,
      c.avgFps,
      c.avgLatencyMs,
    ].join(','),
  );
  return [header, ...rows].join('\n');
}
