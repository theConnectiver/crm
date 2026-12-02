// Web Push scheduler (PUSH-4, PRD 14). Runs a list of triggers, each on its
// own interval, in the `stalwart/sync.ts` style: `setInterval().unref()`, an
// injectable clock and timer, start/stop. A trigger that throws is logged and
// tried again on the next tick; it never stops the other triggers. A trigger
// whose previous run is still going is skipped, so runs never overlap.

export type Trigger = {
  name: string;
  intervalMs: number;
  run(now: Date): Promise<void>;
};

export type SchedulerLog = {
  warn: (msg: string) => void;
};

export type SchedulerOptions = {
  triggers: readonly Trigger[];
  /** Clock in ms, replaceable in tests. */
  now?: () => number;
  /** Calls `fn` every `ms` until the returned function is called. Replaceable in tests. */
  schedule?: (fn: () => void, ms: number) => () => void;
  log?: SchedulerLog;
};

export type PushScheduler = {
  /** Run every trigger (or only the one named) once, now; resolves when done. */
  tick(name?: string): Promise<void>;
  /** Run each trigger now, then on its interval. */
  start(): void;
  /** Stop the timers and wait for the runs in progress. */
  stop(): Promise<void>;
};

const defaultSchedule = (fn: () => void, ms: number) => {
  const timer = setInterval(fn, ms);
  timer.unref();
  return () => clearInterval(timer);
};

export function createPushScheduler(options: SchedulerOptions): PushScheduler {
  const { triggers, log } = options;
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? defaultSchedule;
  const running = new Map<string, Promise<void>>();
  let stops: (() => void)[] = [];

  function runTrigger(trigger: Trigger): Promise<void> {
    const active = running.get(trigger.name);
    if (active) return active;
    const run = (async () => {
      try {
        await trigger.run(new Date(now()));
      } catch (error) {
        const name = error instanceof Error ? error.name : "Error";
        log?.warn(`push: trigger ${trigger.name} failed (${name})`);
      } finally {
        running.delete(trigger.name);
      }
    })();
    running.set(trigger.name, run);
    return run;
  }

  return {
    async tick(name) {
      await Promise.all(
        triggers.filter((t) => !name || t.name === name).map(runTrigger),
      );
    },
    start() {
      if (stops.length > 0) return;
      for (const trigger of triggers) {
        const fire = () => void runTrigger(trigger);
        fire();
        stops.push(schedule(fire, trigger.intervalMs));
      }
    },
    async stop() {
      for (const stop of stops) stop();
      stops = [];
      await Promise.all(running.values());
    },
  };
}
