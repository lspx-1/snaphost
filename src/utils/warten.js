/**
 * Building a server app can take minutes, but Cloudflare gives up after 100 seconds. After WAIT_MS the
 * answer says that it is still building; the work goes on and its outcome ends up in the status of the app.
 */
const WAIT_MS = Number(process.env.BUILD_WAIT_MS) || 75000;

/** address: subdomain, or a function for an app that only gets its address during the work. */
export function orStillBuilding(work, address) {
  return orStillWorking(work, () => {
    const name = (typeof address === 'function' ? address() : address) || null;
    return { building: true, subdomain: name || undefined, message: `${name ? `'${name}'` : 'Die App'} wird noch gebaut. Sieh in etwa einer Minute mit get_app nach, ob der Status running ist, bei error mit get_logs. Schick denselben Auftrag nicht noch einmal.` };
  });
}

/** The same for other long work. answer() is sent if it takes too long. */
export async function orStillWorking(work, answer) {
  let timer;
  const late = new Promise((r) => { timer = setTimeout(r, WAIT_MS, null); });
  try {
    const result = await Promise.race([work, late]);
    if (result) return result;
    const early = answer();
    work.catch((err) => console.warn(`[Später fertig] ${early.message.slice(0, 80)} `, err.message));
    return early;
  } finally {
    clearTimeout(timer);
  }
}

/** With early=1 (MCP) the answer comes before Cloudflare gives up. Everyone else waits. */
export const wantsEarly = (req) => [req.query.early, req.body?.early].some((v) => v === '1' || v === 1 || v === true);
