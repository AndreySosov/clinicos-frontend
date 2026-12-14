import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, type SourceCheckResult } from './api';
import {
  isSourceCheckTerminal,
  SOURCE_CHECK_POLL_INTERVAL_MS,
  sourceCheckStatusPresentation,
  startOrJoinSourceCheck,
  startSourceCheckPolling,
} from './sourceCheckFlow';

afterEach(() => vi.useRealTimers());

function makeCheck(status: string, patch: Partial<SourceCheckResult> = {}): SourceCheckResult {
  return {
    id: 'check-1',
    status,
    requested_from: '2026-01-01',
    requested_through: '2026-01-31',
    processed_through: null,
    publication_count: 0,
    error_message: null,
    coverage_start: null,
    coverage_through: null,
    coverage_state: 'not_reported',
    coverage_message: null,
    ...patch,
  };
}

describe('source check flow', () => {
  it('connects the 202 launch response to polling and finishes only after a terminal response', async () => {
    vi.useFakeTimers();
    const running = makeCheck('running', { processed_through: '2026-01-10', publication_count: 1 });
    const finished = makeCheck('checked_no_changes', { processed_through: '2026-01-31' });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(running), { status: 202 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(running), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(finished), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const accepted = await api.sourceCheck('2026-01-01', '2026-01-31');
    const onFinished = vi.fn();
    const stop = startSourceCheckPolling({
      id: accepted.id,
      getSourceCheck: api.getSourceCheck,
      onResult: vi.fn(),
      onError: vi.fn(),
      onFinished,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(onFinished).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SOURCE_CHECK_POLL_INTERVAL_MS);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/source-checks',
      '/api/source-checks/check-1',
      '/api/source-checks/check-1',
    ]);
    expect(onFinished).toHaveBeenCalledWith(finished);
    stop();
  });

  it('polls a running 202 response sequentially until a terminal success', async () => {
    vi.useFakeTimers();
    const running = makeCheck('running', { processed_through: '2026-01-10', publication_count: 1 });
    const finished = makeCheck('publications_found', { processed_through: '2026-01-31', publication_count: 3 });
    const getSourceCheck = vi.fn().mockResolvedValueOnce(running).mockResolvedValueOnce(finished);
    const onResult = vi.fn();
    const onError = vi.fn();
    const onFinished = vi.fn();
    const stop = startSourceCheckPolling({ id: running.id, getSourceCheck, onResult, onError, onFinished });

    await vi.advanceTimersByTimeAsync(0);
    expect(getSourceCheck).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenLastCalledWith(running);
    await vi.advanceTimersByTimeAsync(SOURCE_CHECK_POLL_INTERVAL_MS - 1);
    expect(getSourceCheck).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(getSourceCheck).toHaveBeenCalledTimes(2);
    expect(onResult).toHaveBeenLastCalledWith(finished);
    expect(onFinished).toHaveBeenCalledWith(finished);
    expect(onError).not.toHaveBeenCalled();
    stop();
  });

  it('joins the current task after a 409 and never retries the POST', async () => {
    const start = vi.fn().mockRejectedValue(new ApiError('Запуск уже выполняется', 409));
    const current = makeCheck('running');
    const getCurrent = vi.fn().mockResolvedValue(current);

    await expect(startOrJoinSourceCheck(start, getCurrent)).resolves.toEqual({ check: current, joined: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(getCurrent).toHaveBeenCalledTimes(1);
  });

  it('keeps failed and incomplete coverage distinct from a successful no-change result', () => {
    expect(isSourceCheckTerminal('failed')).toBe(true);
    expect(isSourceCheckTerminal('incomplete_coverage')).toBe(true);
    expect(sourceCheckStatusPresentation('failed')).toEqual({ label: 'Проверка завершилась ошибкой', tone: 'error' });
    expect(sourceCheckStatusPresentation('incomplete_coverage')).toEqual({ label: 'Проверка завершена с неполным охватом', tone: 'warning' });
    expect(sourceCheckStatusPresentation('checked_no_changes')).toEqual({ label: 'Проверка завершена, изменений не найдено', tone: 'success' });
  });
});
