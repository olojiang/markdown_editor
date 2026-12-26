import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLeadingTrailingDebounce } from '@/renderer/lib/debounce';

describe('createLeadingTrailingDebounce', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs the first call immediately and coalesces rapid follow-up calls', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const debounced = createLeadingTrailingDebounce(run, 100);

    debounced.call();
    expect(run).toHaveBeenCalledTimes(1);

    debounced.call();
    debounced.call();
    debounced.call();
    expect(run).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(99);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('treats a call after the quiet period as a new leading call', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const debounced = createLeadingTrailingDebounce(run, 100);

    debounced.call();
    debounced.call();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(2);

    debounced.call();
    expect(run).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('flushes a pending trailing call immediately and cancel discards it', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const debounced = createLeadingTrailingDebounce(run, 100);

    debounced.call();
    debounced.call();
    debounced.flush();
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(2);

    debounced.call();
    debounced.call();
    debounced.cancel();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(3);

    debounced.call();
    expect(run).toHaveBeenCalledTimes(4);
  });

  it('treats no pending work as a no-op for flush and cancel', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const debounced = createLeadingTrailingDebounce(run, 100);

    debounced.flush();
    debounced.cancel();
    expect(run).not.toHaveBeenCalled();
  });

  it('runs every call synchronously when the delay is zero or negative', () => {
    const run = vi.fn();
    const debounced = createLeadingTrailingDebounce(run, 0);

    debounced.call();
    debounced.call();
    debounced.call();
    debounced.flush();
    debounced.cancel();

    expect(run).toHaveBeenCalledTimes(3);
  });
});
