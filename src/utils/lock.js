const chains = new Map();

/**
 * Run slow work on one app strictly one after the other (deploy, build, rollback, trash,
 * restore, purge, expiry). Without this, a build could finish into an app that is being
 * deleted, or two uploads could overwrite each other's files. Not reentrant.
 */
export function withAppLock(appId, fn) {
  const previous = chains.get(appId) || Promise.resolve();
  const run = previous.then(fn);
  const tail = run.then(() => {}, () => {});
  chains.set(appId, tail);
  tail.then(() => {
    if (chains.get(appId) === tail) chains.delete(appId);
  });
  return run;
}
