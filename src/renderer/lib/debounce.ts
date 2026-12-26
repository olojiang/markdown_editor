export interface DebouncedRunner {
  call(): void;
  flush(): void;
  cancel(): void;
}

export function createLeadingTrailingDebounce(run: () => void, delayMs: number): DebouncedRunner {
  if (delayMs <= 0) {
    return {
      call: run,
      flush: () => {},
      cancel: () => {},
    };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle = true;
  let pending = false;

  function clearTimer(): void {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function schedule(): void {
    clearTimer();
    pending = true;
    timer = setTimeout(() => {
      timer = undefined;
      pending = false;
      idle = true;
      run();
    }, delayMs);
  }

  return {
    call() {
      if (idle) {
        idle = false;
        run();
        return;
      }
      schedule();
    },
    flush() {
      clearTimer();
      idle = true;
      if (pending) {
        pending = false;
        run();
      }
    },
    cancel() {
      clearTimer();
      pending = false;
      idle = true;
    },
  };
}
