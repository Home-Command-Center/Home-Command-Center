import { showsPictures, type Bootstrap } from "./types.ts";
type DemoAdapter = (
  path: string,
  method: string,
  body: unknown,
) => Promise<unknown>;
let demoAdapter: DemoAdapter | null = null;
export function installDemoAdapter(adapter: DemoAdapter) {
  demoAdapter = adapter;
}
export const demoActive = () => demoAdapter !== null;
export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
let reauthHandler: (() => Promise<void>) | null = null,
  reauthFlight: Promise<void> | null = null;
export function setReauthHandler(handler: (() => Promise<void>) | null) {
  reauthHandler = handler;
}
export function requestReauthentication() {
  if (!reauthHandler)
    return Promise.reject(
      new Error("Sign in with your account password to continue."),
    );
  if (!reauthFlight)
    reauthFlight = reauthHandler().finally(() => {
      reauthFlight = null;
    });
  return reauthFlight;
}
export async function request<T = Record<string, unknown>>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  for (const wait of method === "GET" ? RETRY_AFTER : [])
    try {
      return await performRequest(path, method, body, true);
    } catch (e) {
      if (!isAway(e)) throw e;
      await new Promise((done) => setTimeout(done, wait));
    }
  return performRequest(path, method, body, true);
}
/** While the database restarts, reading waits this long between tries. A change
    is not repeated: it may have been saved before the connection was lost. */
const RETRY_AFTER = [500, 1500, 3000];
const isAway = (e: unknown) => e instanceof ApiError && e.status === 503;
async function performRequest<T>(
  path: string,
  method: string,
  body: unknown,
  retry: boolean,
): Promise<T> {
  if (demoAdapter) {
    const data = (await demoAdapter(path, method, body)) as T;
    if (
      path === "/bootstrap" &&
      !(data as Bootstrap).me &&
      !(data as Bootstrap).display
    )
      throw new ApiError("Choose a sample member to continue.", 401);
    if (path === "/bootstrap") setSessionContext(data as Bootstrap);
    return data;
  }
  const response = await fetch("/api" + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = await response.json();
  if (!response.ok) {
    if (retry && data.code === "REAUTH_REQUIRED" && reauthHandler) {
      await requestReauthentication();
      return performRequest(path, method, body, false);
    }
    throw new ApiError(
      data.error || "Request failed",
      response.status,
      data.code,
    );
  }
  if (path === "/bootstrap") setSessionContext(data);
  return data;
}
const CACHE = "hcc-shared-cache-v2",
  PREFIX = "hcc-shared-pending-v2:",
  TRUST = "hcc-trusted-v2",
  OWNER = "hcc-offline-owner-v2";
export type Pending = {
  id: string;
  path: string;
  method: string;
  body: unknown;
  memberId: string;
  kind: string;
  visibility: "household";
  error?: string;
};
let context: { memberId: string; personal: boolean } | null = null;
let legacy: unknown[] = [];
function store() {
  if (demoActive()) return undefined;
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
function parse(value: string | null, fallback: unknown) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}
function migrateLegacy() {
  const s = store();
  if (!s) return;
  const old = parse(s.getItem("hcc-pending-v1"), []);
  if (Array.isArray(old)) legacy.push(...old);
  s.removeItem("hcc-trusted-cache-v1");
  s.removeItem("hcc-pending-v1");
  s.removeItem("hcc-trusted");
}
function purge() {
  const s = store();
  if (!s) return;
  const keys = [];
  for (let i = 0; i < s.length; i++) {
    const key = s.key(i);
    if (key?.startsWith(PREFIX)) keys.push(key);
  }
  for (const key of keys) s.removeItem(key);
  s.removeItem(CACHE);
  s.removeItem(TRUST);
  s.removeItem(OWNER);
}
export function setSessionContext(data: Bootstrap) {
  migrateLegacy();
  const memberId = data.me?.id,
    personal =
      !!memberId &&
      !data.display &&
      !data.pinSession &&
      data.sessionKind === "personal";
  const s = store(),
    old = s?.getItem(OWNER);
  if (!personal || (old && old !== memberId)) purge();
  context = memberId ? { memberId, personal } : null;
}
export const trusted = () =>
  !!context?.personal &&
  store()?.getItem(TRUST) === "yes" &&
  store()?.getItem(OWNER) === context.memberId;
export function setTrusted(value: boolean) {
  if (value && !context?.personal)
    throw new Error(
      "Offline storage is available only on a password-signed-in personal device.",
    );
  if (!value) {
    purge();
    return;
  }
  const s = store();
  if (!s) throw new Error("Browser storage is unavailable.");
  s.setItem(TRUST, "yes");
  s.setItem(OWNER, context!.memberId);
}
export function sharedSnapshot(data: Bootstrap): Bootstrap {
  return {
    ...data,
    resources: data.resources.filter((r) => r.visibility === "household"),
    me: data.me
      ? {
          id: data.me.id,
          name: data.me.name,
          role: data.me.role,
          color: data.me.color,
          // The email is left out, so keep what it decided.
          preferences:
            data.me.role === "child"
              ? { ...data.me.preferences, pictures: showsPictures(data.me) }
              : data.me.preferences,
        }
      : null,
    sensitiveAccess: false,
    recovery: undefined,
  };
}
export function cache(data: Bootstrap) {
  if (
    trusted() &&
    !data.display &&
    !data.pinSession &&
    data.sessionKind === "personal"
  )
    store()?.setItem(CACHE, JSON.stringify(sharedSnapshot(data)));
  else store()?.removeItem(CACHE);
}
export function cached(): Bootstrap | null {
  migrateLegacy();
  const s = store();
  if (!s || s.getItem(TRUST) !== "yes") return null;
  const data = parse(s.getItem(CACHE), null) as Bootstrap | null;
  if (
    !data?.me ||
    data.sessionKind !== "personal" ||
    data.pinSession ||
    data.display ||
    s.getItem(OWNER) !== data.me.id ||
    !Array.isArray(data.resources) ||
    !Array.isArray(data.members) ||
    !Array.isArray(data.completions) ||
    !Array.isArray(data.balances) ||
    !Array.isArray(data.redemptions)
  )
    return null;
  context = { memberId: data.me.id, personal: true };
  return sharedSnapshot(data);
}
export function legacyDrafts(memberId: string) {
  return context?.personal && context.memberId === memberId
    ? legacy.filter(
        (p): p is { memberId: string } =>
          !!p &&
          typeof p === "object" &&
          "memberId" in p &&
          p.memberId === memberId,
      )
    : [];
}
export function clearLegacyDrafts(memberId: string) {
  legacy = legacy.filter(
    (p) =>
      !(
        p &&
        typeof p === "object" &&
        "memberId" in p &&
        p.memberId === memberId
      ),
  );
}
export function pending(): Pending[] {
  if (!context?.personal) return [];
  const data = parse(store()?.getItem(PREFIX + context.memberId) || null, []);
  return Array.isArray(data)
    ? data.filter(
        (p): p is Pending =>
          !!p &&
          p.memberId === context!.memberId &&
          p.visibility === "household" &&
          typeof p.id === "string" &&
          typeof p.path === "string",
      )
    : [];
}
export function enqueue(item: Pending) {
  if (!trusted() || item.memberId !== context?.memberId)
    throw new Error(
      "Enable shared-data offline access on your personal device before making offline changes.",
    );
  const body = item.body as Record<string, unknown> | null;
  const allowed = [
    "list",
    "note",
    "routine",
    "chore",
    "meal",
    "event",
    "reminder",
  ];
  if (
    item.visibility !== "household" ||
    !allowed.includes(item.kind) ||
    !body ||
    body.visibility === "private"
  )
    throw new Error(
      "Private notes and lists require an online connection and are never queued on this device.",
    );
  const create =
    item.method === "POST" &&
    item.path === "/resources" &&
    body.visibility === "household" &&
    body.kind === item.kind;
  const edit =
    ["PATCH", "DELETE"].includes(item.method) &&
    /^\/resources\/[a-f0-9-]{36}$/.test(item.path);
  const complete =
    item.method === "POST" &&
    ["routine", "chore"].includes(item.kind) &&
    /^\/resources\/[a-f0-9-]{36}\/(complete|progress)$/.test(item.path);
  if (!create && !edit && !complete)
    throw new Error("This action requires a connection to your home server.");
  store()!.setItem(
    PREFIX + context!.memberId,
    JSON.stringify([...pending(), item]),
  );
}
export function discard(id: string) {
  if (context?.personal)
    store()?.setItem(
      PREFIX + context.memberId,
      JSON.stringify(pending().filter((p) => p.id !== id)),
    );
}
let syncFlight: Promise<void> | null = null;
export function sync(memberId: string) {
  if (context?.memberId !== memberId || !context.personal)
    return Promise.resolve();
  if (syncFlight) return syncFlight;
  syncFlight = runSync(memberId).finally(() => {
    syncFlight = null;
  });
  return syncFlight;
}
async function runSync(memberId: string) {
  for (const item of pending()) {
    if (context?.memberId !== memberId || !context.personal) return;
    try {
      await request(item.path, item.method, item.body);
      if (context?.memberId !== memberId) return;
      discard(item.id);
    } catch (e) {
      if (e instanceof ApiError && !isAway(e) && context?.memberId === memberId)
        store()?.setItem(
          PREFIX + memberId,
          JSON.stringify(
            pending().map((p) =>
              p.id === item.id ? { ...p, error: e.message } : p,
            ),
          ),
        );
      throw e;
    }
  }
}
export function forget() {
  purge();
  migrateLegacy();
  context = null;
  legacy = [];
}
export function download(name: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const uid = () =>
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (
          Number(c) ^
          (crypto.getRandomValues(new Uint8Array(1))[0] &
            (15 >> (Number(c) / 4)))
        ).toString(16),
      );
migrateLegacy();
