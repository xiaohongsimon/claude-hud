import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { getHudPluginDir } from './claude-config-dir.js';
import type { StdinData, TokenTrackerData } from './types.js';

interface TokenTrackerState {
  current: {
    transcriptPath: string;
    inputTokens: number;
    outputTokens: number;
  };
  today: {
    date: string;
    inputTokens: number;
    outputTokens: number;
    sessions: number;
  };
  cumulative: {
    inputTokens: number;
    outputTokens: number;
    since: string;
  };
}

function getTrackerPath(): string {
  return path.join(getHudPluginDir(os.homedir()), '.token-tracker.json');
}

function getTodayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function createEmptyState(today: string): TokenTrackerState {
  return {
    current: { transcriptPath: '', inputTokens: 0, outputTokens: 0 },
    today: { date: today, inputTokens: 0, outputTokens: 0, sessions: 0 },
    cumulative: { inputTokens: 0, outputTokens: 0, since: today },
  };
}

function readState(): TokenTrackerState {
  const trackerPath = getTrackerPath();
  try {
    if (!fs.existsSync(trackerPath)) {
      return createEmptyState(getTodayDate());
    }
    const content = fs.readFileSync(trackerPath, 'utf-8');
    return JSON.parse(content) as TokenTrackerState;
  } catch {
    return createEmptyState(getTodayDate());
  }
}

function writeState(state: TokenTrackerState): void {
  const trackerPath = getTrackerPath();
  try {
    const dir = path.dirname(trackerPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(trackerPath, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Silently fail — don't break the HUD for a write error
  }
}

function buildResult(state: TokenTrackerState): TokenTrackerData {
  return {
    today: {
      tokens: state.today.inputTokens + state.today.outputTokens
        + state.current.inputTokens + state.current.outputTokens,
      sessions: state.today.sessions + (state.current.transcriptPath ? 1 : 0),
    },
    cumulative: {
      tokens: state.cumulative.inputTokens + state.cumulative.outputTokens
        + state.current.inputTokens + state.current.outputTokens,
      since: state.cumulative.since,
    },
  };
}

export function updateTokenTracker(stdin: StdinData): TokenTrackerData | null {
  const transcriptPath = stdin.transcript_path ?? '';
  const usage = stdin.context_window?.current_usage;

  if (!transcriptPath || !usage) {
    try {
      return buildResult(readState());
    } catch {
      return null;
    }
  }

  const inputTokens = (usage.input_tokens ?? 0)
    + (usage.cache_creation_input_tokens ?? 0)
    + (usage.cache_read_input_tokens ?? 0);
  const outputTokens = usage.output_tokens ?? 0;

  const state = readState();
  const today = getTodayDate();
  let dirty = false;

  // Day rollover
  if (state.today.date !== today) {
    state.today = { date: today, inputTokens: 0, outputTokens: 0, sessions: 0 };
    dirty = true;
  }

  // Session change — flush previous session peaks to totals
  if (state.current.transcriptPath && state.current.transcriptPath !== transcriptPath) {
    state.today.inputTokens += state.current.inputTokens;
    state.today.outputTokens += state.current.outputTokens;
    state.today.sessions += 1;

    state.cumulative.inputTokens += state.current.inputTokens;
    state.cumulative.outputTokens += state.current.outputTokens;

    state.current = { transcriptPath, inputTokens: 0, outputTokens: 0 };
    dirty = true;
  }

  // First session ever
  if (!state.current.transcriptPath) {
    state.current.transcriptPath = transcriptPath;
    dirty = true;
  }

  // Update peaks for current session
  if (inputTokens > state.current.inputTokens) {
    state.current.inputTokens = inputTokens;
    dirty = true;
  }
  if (outputTokens > state.current.outputTokens) {
    state.current.outputTokens = outputTokens;
    dirty = true;
  }

  if (dirty) {
    writeState(state);
  }

  return buildResult(state);
}
