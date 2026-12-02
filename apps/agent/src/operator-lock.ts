/**
 * One operator transaction at a time in this process. The rules runner and "pay for me" both sign
 * with the operator key on their own timers; two sends at once could pick the same nonce, and one of
 * them would be dropped or replace the other.
 */
let tail: Promise<unknown> = Promise.resolve();

export function withOperator<T>(f: () => Promise<T>): Promise<T> {
  const run = tail.then(f, f);
  tail = run.catch(() => undefined);
  return run;
}
