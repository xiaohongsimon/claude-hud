import type { RenderContext } from '../../types.js';
import { dim, cyan, RESET } from '../colors.js';

function formatTokenCount(count: number): string {
  if (count < 1000) return String(count);
  if (count < 1_000_000) return `${(count / 1000).toFixed(count < 10000 ? 1 : 0)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

export function renderTokensLine(ctx: RenderContext): string | null {
  const display = ctx.config?.display;

  if (display?.showTokens === false) {
    return null;
  }

  const tracker = ctx.tokenTracker;
  if (!tracker) {
    return null;
  }

  const todayTotal = tracker.today.input + tracker.today.output;
  const cumulativeTotal = tracker.cumulative.input + tracker.cumulative.output;

  if (todayTotal === 0 && cumulativeTotal === 0) {
    return null;
  }

  const label = dim('Tokens');

  const todayTotalStr = cyan(formatTokenCount(todayTotal));
  const sessions = tracker.today.sessions;
  const todayPart = `${dim('today')} ${todayTotalStr} ${dim(`(${sessions} sess)`)}`;

  return `${label} ${todayPart}`;
}
