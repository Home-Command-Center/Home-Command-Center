import pg from "pg";

// PostgreSQL stopping or starting, or not reachable (restarting container).
const LOST_CODES = new Set([
  "57P01",
  "57P02",
  "57P03",
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "ETIMEDOUT",
]);
/** True when a query failed because the database is away, not because of the query. */
export function databaseAway(e) {
  return (
    LOST_CODES.has(e?.code) ||
    /^08/.test(e?.code || "") ||
    // These come from pg itself and have no code.
    /^(Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error)/.test(
      e?.message || "",
    )
  );
}

/**
 * The app's database pool. PostgreSQL can close connections at any time, for
 * example when it restarts. Without these listeners Node treats that as an
 * uncaught error and stops the app; with them the pool drops the connection and
 * the next request opens a new one.
 */
export function createPool(options = {}, log = console) {
  const pool = new pg.Pool({ connectionTimeoutMillis: 5000, ...options });
  const lost = (e) =>
    log.warn("Database connection lost:", e.code || e.message);
  // Connections waiting in the pool report here.
  pool.on("error", lost);
  // A connection in use has no listener of its own between two queries.
  pool.on("acquire", (client) => client.on("error", lost));
  pool.on("release", (_error, client) => client.off("error", lost));
  return pool;
}
