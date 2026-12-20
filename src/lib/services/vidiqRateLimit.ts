import pg from "pg";
import { getDatabaseUrl } from "../prisma";

export const VIDIQ_MIN_GAP_MS = 30000;
const REQUEST_TIMEOUT_MS = 20000;
const LOCK_ID = 430032;
export const VIDIQ_GAP_KEY = "vidiq-global-request";
const pool = new pg.Pool({ connectionString: getDatabaseUrl(), max: 2, idleTimeoutMillis: 1000, allowExitOnIdle: true });
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// One lock across endpoints, tokens, web processes and workers. The deadline is
// committed before sending, so a killed process does not erase the cooldown.
export async function vidiqFetch(url: string | URL, init: RequestInit): Promise<Response> {
  if (new URL(url).origin !== "https://api.vidiq.com") throw new Error("Unexpected VidIQ API origin");
  for (;;) {
    const client = await pool.connect();
    let locked = false;
    let broken = false;
    const abort = new AbortController();
    const onError = () => { broken = true; abort.abort(); };
    client.on("error", onError);
    let waitMs = 1000;
    try {
      locked = (await client.query("SELECT pg_try_advisory_lock($1) AS acquired", [LOCK_ID])).rows[0].acquired;
      if (locked) {
        const gate = await client.query('SELECT GREATEST(0, EXTRACT(EPOCH FROM ("until" - clock_timestamp())) * 1000) AS wait FROM api_cooldowns WHERE key = $1', [VIDIQ_GAP_KEY]);
        waitMs = Math.ceil(Number(gate.rows[0]?.wait || 0));
        if (waitMs <= 0) {
          // Timeout plus gap guards a crash immediately after dispatch.
          await client.query(`INSERT INTO api_cooldowns (key, "until") VALUES ($1, clock_timestamp() + $2 * interval '1 millisecond') ON CONFLICT (key) DO UPDATE SET "until" = EXCLUDED."until"`, [VIDIQ_GAP_KEY, REQUEST_TIMEOUT_MS + VIDIQ_MIN_GAP_MS]);
          try {
            return await fetch(url, { ...init, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) });
          } finally {
            // Keep the whole minimum gap after completion, including HTTP/network failures.
            await client.query(`UPDATE api_cooldowns SET "until" = clock_timestamp() + $2 * interval '1 millisecond' WHERE key = $1`, [VIDIQ_GAP_KEY, VIDIQ_MIN_GAP_MS]);
          }
        }
      }
    } finally {
      try {
        if (locked && !broken) await client.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]);
      } catch { broken = true; }
      client.removeListener("error", onError);
      client.release(broken);
    }
    await sleep(Math.min(30000, Math.max(100, waitMs)));
  }
}
