import type { SourceCheckResult } from './api';
import { ApiError } from './api';

export const SOURCE_CHECK_POLL_INTERVAL_MS = 2500;
export const MAX_SOURCE_CHECK_DAYS = 31;

const terminalStatuses = new Set([
  'checked_no_changes',
  'publications_found',
  'incomplete_coverage',
  'failed',
  'cancelled',
]);

export function isSourceCheckTerminal(status: string) {
  return terminalStatuses.has(status);
}

export function sourceCheckStatusPresentation(status: string) {
  const presentations: Record<string, { label: string; tone: 'running' | 'success' | 'warning' | 'error' }> = {
    running: { label: 'Проверка выполняется', tone: 'running' },
    checked_no_changes: { label: 'Проверка завершена, изменений не найдено', tone: 'success' },
    publications_found: { label: 'Публикации найдены', tone: 'success' },
    incomplete_coverage: { label: 'Проверка завершена с неполным охватом', tone: 'warning' },
    failed: { label: 'Проверка завершилась ошибкой', tone: 'error' },
    cancelled: { label: 'Запуск отменён', tone: 'warning' },
  };
  return presentations[status] ?? { label: `Результат: ${statusLabel(status)}`, tone: 'warning' as const };
}

export function sourceCheckCompletionNotice(status: string) {
  if (status === 'checked_no_changes') return 'Проверка завершена. Изменений не найдено.';
  if (status === 'publications_found') return 'Проверка завершена. Найденные публикации доступны в списке.';
  return '';
}

export function statusLabel(status: string) {
  const labels: Record<string, string> = {
    incomplete: 'Неполный охват',
    not_reported: 'Охват не указан',
    unavailable: 'Недоступно',
    complete: 'Полный охват',
  };
  return labels[status] || status;
}

export async function startOrJoinSourceCheck(
  start: () => Promise<SourceCheckResult>,
  getCurrent: () => Promise<SourceCheckResult | null>,
): Promise<{ check: SourceCheckResult | null; joined: boolean }> {
  try {
    return { check: await start(), joined: false };
  } catch (reason) {
    if (!(reason instanceof ApiError) || reason.status !== 409) throw reason;
    return { check: await getCurrent(), joined: true };
  }
}

export function startSourceCheckPolling(options: {
  id: string;
  getSourceCheck: (id: string) => Promise<SourceCheckResult>;
  onResult: (result: SourceCheckResult) => void;
  onError: (reason: unknown) => void;
  onFinished: (result: SourceCheckResult) => void;
  intervalMs?: number;
}) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const intervalMs = options.intervalMs ?? SOURCE_CHECK_POLL_INTERVAL_MS;

  async function poll() {
    if (stopped) return;
    try {
      const result = await options.getSourceCheck(options.id);
      if (stopped) return;
      options.onResult(result);
      if (isSourceCheckTerminal(result.status)) {
        stopped = true;
        options.onFinished(result);
        return;
      }
    } catch (reason) {
      if (stopped) return;
      options.onError(reason);
    }
    if (!stopped) timer = setTimeout(() => void poll(), intervalMs);
  }

  void poll();
  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}
