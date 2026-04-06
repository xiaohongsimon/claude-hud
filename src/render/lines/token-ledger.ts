import type { RenderContext } from '../../types.js';
import { dim, cyan, label as labelColor } from '../colors.js';
import { t } from '../../i18n/index.js';

function formatTokenCount(count: number): string {
  if (count < 1000) return String(count);
  if (count < 1_000_000) return `${(count / 1000).toFixed(count < 10000 ? 1 : 0)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

export function renderTokenLedgerLine(ctx: RenderContext): string | null {
  const display = ctx.config?.display;

  if (display?.showTokenLedger === false) {
    return null;
  }

  const tracker = ctx.tokenTracker;
  if (!tracker) {
    return null;
  }

  if (tracker.today.tokens === 0 && tracker.cumulative.tokens === 0) {
    return null;
  }

  const colors = ctx.config?.colors;
  const todayStr = cyan(formatTokenCount(tracker.today.tokens));
  const sessions = tracker.today.sessions;
  const totalStr = cyan(formatTokenCount(tracker.cumulative.tokens));

  return labelColor(
    `${t('label.tokenLedger')} ${t('label.today')} ${todayStr} ${dim(`(${sessions} sess)`)} | ${t('label.total')} ${totalStr} ${dim(`since ${tracker.cumulative.since}`)}`,
    colors,
  );
}
