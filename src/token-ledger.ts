import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { getHudPluginDir } from './claude-config-dir.js';
import type { StdinData } from './types.js';
import type { TokenTrackerData } from './types.js';

interface TokenTrackerState {
  current: {
    transcriptPath: string;
    inputTokens: number;       // accumulated total (delta-based)
    outputTokens: number;      // accumulated total (delta-based)
    cacheTokens: number;       // accumulated total (delta-based)
    lastSeenInput: number;     // last raw value from stdin (for delta calc)
    lastSeenOutput: number;
    lastSeenCache: number;
  };
  today: {
    date: string;
    inputTokens: number;
    outputTokens: number;
    cacheTokens: number;
    sessions: number;
  };
  cumulative: {
    inputTokens: number;
    outputTokens: number;
    cacheTokens: number;
    since: string;
  };
}

function getTrackerPath(): string {
  return path.join(getHudPluginDir(os.homedir()), '.token-tracker.json');
}

function getHistoryPath(): string {
  return path.join(getHudPluginDir(os.homedir()), '.token-history.json');
}

interface DayHistory {
  date: string;
  inputTokens: number;
  outputTokens: number;
  cacheTokens: number;
  sessions: number;
}

function appendDayToHistory(dayData: DayHistory): void {
  const historyPath = getHistoryPath();
  let history: DayHistory[] = [];
  try {
    if (fs.existsSync(historyPath)) {
      history = JSON.parse(fs.readFileSync(historyPath, 'utf-8'));
    }
  } catch {}
  if (history.some(h => h.date === dayData.date)) return;
  history.push(dayData);
  if (history.length > 90) history = history.slice(-90);
  try {
    fs.writeFileSync(historyPath, JSON.stringify(history, null, 2), 'utf-8');
  } catch {}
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
    current: { transcriptPath: '', inputTokens: 0, outputTokens: 0, cacheTokens: 0, lastSeenInput: 0, lastSeenOutput: 0, lastSeenCache: 0 },
    today: { date: today, inputTokens: 0, outputTokens: 0, cacheTokens: 0, sessions: 0 },
    cumulative: { inputTokens: 0, outputTokens: 0, cacheTokens: 0, since: today },
  };
}

function readState(): TokenTrackerState {
  const trackerPath = getTrackerPath();
  try {
    if (!fs.existsSync(trackerPath)) {
      return createEmptyState(getTodayDate());
    }
    const content = fs.readFileSync(trackerPath, 'utf-8');
    const state = JSON.parse(content) as TokenTrackerState;
    // Migrate old format: if lastSeen* fields are missing, initialize from current values
    if (state.current && typeof state.current.lastSeenInput !== 'number') {
      state.current.lastSeenInput = state.current.inputTokens;
      state.current.lastSeenOutput = state.current.outputTokens;
      state.current.lastSeenCache = state.current.cacheTokens;
    }
    return state;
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
    // Silently fail
  }
}

export function updateTokenTracker(stdin: StdinData): TokenTrackerData | null {
  const transcriptPath = stdin.transcript_path ?? '';
  const usage = stdin.context_window?.current_usage;

  if (!transcriptPath || !usage) {
    try {
      const state = readState();
      return {
        today: {
          input: state.today.inputTokens + state.current.inputTokens,
          output: state.today.outputTokens + state.current.outputTokens,
          cache: state.today.cacheTokens + state.current.cacheTokens,
          sessions: state.today.sessions + (state.current.transcriptPath ? 1 : 0),
        },
        cumulative: {
          input: state.cumulative.inputTokens + state.current.inputTokens,
          output: state.cumulative.outputTokens + state.current.outputTokens,
          cache: state.cumulative.cacheTokens + state.current.cacheTokens,
          since: state.cumulative.since,
        },
      };
    } catch {
      return null;
    }
  }

  const inputTokens = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  const outputTokens = usage.output_tokens ?? 0;
  const cacheTokens = (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);

  const state = readState();
  const today = getTodayDate();
  let dirty = false;

  if (state.today.date !== today) {
    // Save previous day to history before resetting
    const prevTotal = state.today.inputTokens + state.today.outputTokens + state.current.inputTokens + state.current.outputTokens;
    if (prevTotal > 0) {
      appendDayToHistory({
        date: state.today.date,
        inputTokens: state.today.inputTokens + state.current.inputTokens,
        outputTokens: state.today.outputTokens + state.current.outputTokens,
        cacheTokens: state.today.cacheTokens + state.current.cacheTokens,
        sessions: state.today.sessions + (state.current.transcriptPath ? 1 : 0),
      });
    }
    state.cumulative.inputTokens += state.current.inputTokens;
    state.cumulative.outputTokens += state.current.outputTokens;
    state.cumulative.cacheTokens += state.current.cacheTokens;
    state.current = { transcriptPath: '', inputTokens: 0, outputTokens: 0, cacheTokens: 0, lastSeenInput: 0, lastSeenOutput: 0, lastSeenCache: 0 };
    state.today = { date: today, inputTokens: 0, outputTokens: 0, cacheTokens: 0, sessions: 0 };
    dirty = true;
  }

  if (state.current.transcriptPath && state.current.transcriptPath !== transcriptPath) {
    state.today.inputTokens += state.current.inputTokens;
    state.today.outputTokens += state.current.outputTokens;
    state.today.cacheTokens += state.current.cacheTokens;
    state.today.sessions += 1;
    state.cumulative.inputTokens += state.current.inputTokens;
    state.cumulative.outputTokens += state.current.outputTokens;
    state.cumulative.cacheTokens += state.current.cacheTokens;
    state.current = { transcriptPath, inputTokens: 0, outputTokens: 0, cacheTokens: 0, lastSeenInput: 0, lastSeenOutput: 0, lastSeenCache: 0 };
    dirty = true;
  }

  if (!state.current.transcriptPath) {
    state.current.transcriptPath = transcriptPath;
    dirty = true;
  }

  // Delta accumulation: accumulate positive deltas, update baseline on any change
  if (inputTokens > state.current.lastSeenInput) {
    state.current.inputTokens += (inputTokens - state.current.lastSeenInput);
    dirty = true;
  }
  if (outputTokens > state.current.lastSeenOutput) {
    state.current.outputTokens += (outputTokens - state.current.lastSeenOutput);
    dirty = true;
  }
  if (cacheTokens > state.current.lastSeenCache) {
    state.current.cacheTokens += (cacheTokens - state.current.lastSeenCache);
    dirty = true;
  }
  // Always update lastSeen (even on decrease from context compression)
  if (inputTokens !== state.current.lastSeenInput) { state.current.lastSeenInput = inputTokens; dirty = true; }
  if (outputTokens !== state.current.lastSeenOutput) { state.current.lastSeenOutput = outputTokens; dirty = true; }
  if (cacheTokens !== state.current.lastSeenCache) { state.current.lastSeenCache = cacheTokens; dirty = true; }

  if (dirty) { writeState(state); }

  return {
    today: {
      input: state.today.inputTokens + state.current.inputTokens,
      output: state.today.outputTokens + state.current.outputTokens,
      cache: state.today.cacheTokens + state.current.cacheTokens,
      sessions: state.today.sessions + 1,
    },
    cumulative: {
      input: state.cumulative.inputTokens + state.current.inputTokens,
      output: state.cumulative.outputTokens + state.current.outputTokens,
      cache: state.cumulative.cacheTokens + state.current.cacheTokens,
      since: state.cumulative.since,
    },
  };
}
