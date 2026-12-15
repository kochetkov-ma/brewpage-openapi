/** Time limits of one call, all released by `end`, so nothing of a finished call waits for a timer. */
export interface Deadlines {
  /** Aborts with a TimeoutError after `ms`; after `end` it never fires. */
  after(ms: number): AbortSignal;
  end(): void;
}

export function deadlines(): Deadlines {
  const timers = new Set<NodeJS.Timeout>();
  let ended = false;
  return {
    after(ms) {
      const controller = new AbortController();
      if (!ended) timers.add(setTimeout(() => controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")), ms).unref());
      return controller.signal;
    },
    end() {
      ended = true;
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    },
  };
}
