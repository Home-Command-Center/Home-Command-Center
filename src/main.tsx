import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Auth from "./Auth";
import Editor from "./Editor";
import Preferences from "./Preferences";
import Vault from "./Vault";
import Reauthentication from "./Reauthentication";
import useDisplayRelock from "./useDisplayRelock";
import {
  request,
  ApiError,
  cached,
  cache,
  enqueue,
  sync,
  pending,
  forget,
  trusted,
  uid,
  setReauthHandler,
  sharedSnapshot,
} from "./api";
import {
  MODULES,
  type Bootstrap,
  type Resource,
  type ResourceData,
  type Member,
  type Module,
} from "./types";
import "./style.css";
const labels: Record<string, string> = {
  today: "Overview",
  calendar: "Calendar",
  routines: "Routines",
  chores: "Chores",
  meals: "Meal planner",
  lists: "Lists",
  rewards: "Stars & rewards",
  notes: "Notes",
  vault: "Private space",
  preferences: "Preferences",
  people: "Household",
};
const icons: Record<string, string> = {
  today: "◫",
  calendar: "▦",
  routines: "↻",
  chores: "✓",
  meals: "◒",
  lists: "☷",
  rewards: "✦",
  notes: "▤",
  vault: "⌑",
  preferences: "⚙",
  people: "◎",
};
const kindFor: Record<string, string> = {
  calendar: "event",
  routines: "routine",
  chores: "chore",
  meals: "meal",
  lists: "list",
  rewards: "reward",
  notes: "note",
};
const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function period(r: Resource, date: string) {
  if (r.data.repeat === "once") return "once";
  if (r.data.repeat === "weekly") {
    const d = new Date(date + "T12:00:00");
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return localDate(d);
  }
  return date;
}
function Avatar({ member }: { member: Member }) {
  return (
    <span
      className="avatar"
      style={{ "--member-color": member.color } as React.CSSProperties}
    >
      {member.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
function Empty({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: () => void;
}) {
  return (
    <div className="empty">
      <span className="empty-symbol">＋</span>
      <h3>{title}</h3>
      <p>{detail}</p>
      {action && (
        <button className="primary" onClick={action}>
          Add your first item
        </button>
      )}
    </div>
  );
}
function App() {
  const [state, setState] = useState<Bootstrap | null>(null),
    [setup, setSetup] = useState(false),
    [googleConfigured, setGoogleConfigured] = useState(false),
    [loading, setLoading] = useState(true),
    [authenticated, setAuthenticated] = useState(false),
    [page, setPage] = useState("today"),
    [filter, setFilter] = useState("everyone"),
    [editor, setEditor] = useState<{ kind: string; item?: Resource } | null>(
      null,
    ),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [offline, setOffline] = useState(!navigator.onLine),
    [busy, setBusy] = useState(false),
    [unlock, setUnlock] = useState(false),
    [pin, setPin] = useState(""),
    [unlockMember, setUnlockMember] = useState(""),
    [clock, setClock] = useState(new Date()),
    [calendarDate, setCalendarDate] = useState(localDate()),
    [calendarView, setCalendarView] = useState("week");
  const [newItems, setNewItems] = useState<Record<string, string>>({}),
    [search, setSearch] = useState("");
  const notify = (s: string) => {
    setNotice(s);
    setTimeout(() => setNotice(""), 6000);
  };
  const epoch = useRef(0),
    lockPending = useRef(false);
  const [reauth, setReauth] = useState(false),
    [accountLogin, setAccountLogin] = useState(false);
  const reauthWait = useRef<{
    resolve: () => void;
    reject: (reason: Error) => void;
  } | null>(null);
  function cancelReauth() {
    reauthWait.current?.reject(new Error("Password confirmation cancelled."));
    reauthWait.current = null;
    setReauth(false);
  }
  useEffect(() => {
    setReauthHandler(
      () =>
        new Promise<void>((resolve, reject) => {
          reauthWait.current = { resolve, reject };
          setReauth(true);
        }),
    );
    return () => {
      setReauthHandler(null);
      reauthWait.current?.reject(new Error("Session changed."));
    };
  }, []);
  function clearPersonal() {
    epoch.current++;
    cancelReauth();
    forget();
    setEditor(null);
    setPage("today");
    setUnlock(false);
    setPin("");
    setAccountLogin(false);
  }
  async function lockDisplay() {
    setBusy(true);
    lockPending.current = true;
    clearPersonal();
    setState((current) =>
      current
        ? {
            ...sharedSnapshot(current),
            me: null,
            display: true,
            pinSession: false,
            sessionKind: "display",
          }
        : current,
    );
    try {
      await request("/display", "POST", {});
      lockPending.current = false;
      await refresh();
    } catch {
      setError(
        "The profile is hidden. Reconnect to finish locking this display.",
      );
    } finally {
      setBusy(false);
    }
  }
  const householdToday = () => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: state?.household.settings.timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const get = (key: string) => parts.find((p) => p.type === key)!.value;
    return `${get("year")}-${get("month")}-${get("day")}`;
  };
  async function refresh() {
    const generation = epoch.current;
    try {
      if (lockPending.current) {
        await request("/display", "POST", {});
        lockPending.current = false;
        setError("");
      }
      const data = await request<Bootstrap>("/bootstrap");
      if (generation !== epoch.current) return;
      if (data.display) {
        setEditor(null);
        setPage("today");
        cancelReauth();
      }
      if (data.me && pending().some((p) => p.memberId === data.me!.id)) {
        try {
          await sync(data.me.id);
          const fresh = await request<Bootstrap>("/bootstrap");
          if (generation !== epoch.current) return;
          setState(fresh);
          cache(fresh);
        } catch (e) {
          if (generation !== epoch.current) return;
          setState(data);
          setError((e as Error).message);
        }
      } else {
        setState(data);
        cache(data);
      }
      setAuthenticated(true);
      setOffline(false);
    } catch (e) {
      if (generation !== epoch.current) return;
      if (e instanceof ApiError && e.status === 401) {
        forget();
        setState(null);
        setAuthenticated(false);
      } else {
        const saved = cached();
        if (saved) {
          setState(saved);
          setAuthenticated(true);
          setOffline(true);
        } else throw e;
      }
    }
  }
  useEffect(() => {
    void (async () => {
      try {
        const s = await request<{
          setupRequired: boolean;
          googleConfigured: boolean;
        }>("/status");
        setSetup(s.setupRequired);
        setGoogleConfigured(s.googleConfigured);
        if (!s.setupRequired) await refresh();
      } catch (e) {
        const saved = cached();
        if (saved) {
          setState(saved);
          setAuthenticated(true);
          setOffline(true);
        } else setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
    const online = () => {
      void refresh().catch((e) => setError(e.message));
    };
    const off = () => setOffline(true);
    window.addEventListener("online", online);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!authenticated || offline) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh().catch(() => {});
    }, 30000);
    return () => clearInterval(timer);
  }, [authenticated, offline, editor]);
  useDisplayRelock(!!state?.pinSession, state?.sessionExpiresAt, lockDisplay);
  const reminded = useRef(new Set<string>());
  useEffect(() => {
    if (
      !state ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    )
      return;
    for (const r of state.resources.filter((r) =>
      ["event", "reminder"].includes(r.kind),
    )) {
      if (r.data.allDay) continue;
      const ms = Date.parse(r.data.start || "") - clock.getTime();
      if (ms >= 0 && ms <= 15 * 60000 && !reminded.current.has(r.id)) {
        new Notification(r.data.title, {
          body: `Starts ${new Date(r.data.start!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
          tag: r.id,
        });
        reminded.current.add(r.id);
      }
    }
  }, [state, clock]);
  async function mutate(
    path: string,
    method: string,
    body: unknown,
    optimistic?: (s: Bootstrap) => Bootstrap,
  ) {
    if (!state?.me) {
      setError("Unlock a personal profile to make changes.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (offline) {
        if (!optimistic)
          throw new Error(
            "This action needs a connection to your home server.",
          );
        const payload = body as { kind?: string; visibility?: string };
        const resourceId = path.split("/")[2],
          item = state.resources.find((r) => r.id === resourceId);
        const kind = path === "/resources" ? payload.kind : item?.kind;
        const visibility =
          path === "/resources" ? payload.visibility : item?.visibility;
        if (visibility !== "household" || payload.visibility === "private")
          throw new Error(
            "Private notes and lists require an online connection and are never saved offline.",
          );
        enqueue({
          id: uid(),
          path,
          method,
          body,
          memberId: state.me.id,
          kind: kind || "",
          visibility: "household",
        });
        const next = optimistic(state);
        setState(next);
        cache(next);
        notify("Saved on this trusted device. Will sync after reconnecting.");
      } else {
        const result = await request<{
          delivery?: { results: { status: string }[] };
        }>(path, method, body);
        await refresh();
        notify(
          result.delivery?.results.some((r) =>
            ["failed", "invitation-needed"].includes(r.status),
          )
            ? "Saved to household. Some external deliveries need a configured, authorized calendar."
            : "Saved.",
        );
      }
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  }
  const perform = (fn: () => Promise<unknown>) => {
    void fn().catch(() => {});
  };
  async function saveResource(
    data: ResourceData,
    visibility: "private" | "household",
  ) {
    if (!editor || !state?.me) return;
    const item = editor.item,
      id = item?.id || uid();
    const body = item
      ? { data, visibility, version: item.version }
      : { id, kind: editor.kind, data, visibility };
    await mutate(
      item ? "/resources/" + id : "/resources",
      item ? "PATCH" : "POST",
      body,
      (s) => ({
        ...s,
        resources: item
          ? s.resources.map((r) =>
              r.id === id
                ? { ...r, data, visibility, version: r.version + 1 }
                : r,
            )
          : [
              {
                id,
                kind: editor.kind,
                owner_id: s.me!.id,
                visibility,
                data,
                version: 1,
                updated_at: new Date().toISOString(),
              },
              ...s.resources,
            ],
      }),
    );
  }
  async function updateResource(r: Resource, data: ResourceData) {
    await mutate(
      "/resources/" + r.id,
      "PATCH",
      { data, version: r.version },
      (s) => ({
        ...s,
        resources: s.resources.map((x) =>
          x.id === r.id ? { ...x, data, version: x.version + 1 } : x,
        ),
      }),
    );
  }
  function remove(r: Resource) {
    if (confirm(`Delete “${r.data.title}”?`))
      perform(() =>
        mutate("/resources/" + r.id, "DELETE", {}, (s) => ({
          ...s,
          resources: s.resources.filter((x) => x.id !== r.id),
        })),
      );
  }
  async function complete(r: Resource) {
    const memberId =
      r.data.assignee || (filter !== "everyone" ? filter : state?.me?.id);
    if (!memberId) return;
    const date = householdToday();
    await mutate(
      "/resources/" + r.id + "/complete",
      "POST",
      { memberId, date },
      (s) => ({
        ...s,
        completions: [
          ...s.completions,
          {
            resource_id: r.id,
            member_id: memberId,
            period: period(r, date),
            stars: r.data.stars || 0,
          },
        ],
        balances: s.balances.map((b) =>
          b.id === memberId
            ? { ...b, balance: String(Number(b.balance) + (r.data.stars || 0)) }
            : b,
        ),
      }),
    );
  }
  async function updateRoutineStep(
    r: Resource,
    index: number,
    checked: boolean,
  ) {
    const memberId =
      r.data.assignee || (filter !== "everyone" ? filter : state?.me?.id);
    if (!memberId) return;
    const date = householdToday(),
      p = period(r, date);
    await mutate(
      "/resources/" + r.id + "/progress",
      "POST",
      { memberId, date, index, done: checked },
      (s) => {
        const previous = (s.progress || []).find(
          (x) =>
            x.resource_id === r.id &&
            x.member_id === memberId &&
            x.period === p,
        );
        const steps = checked
          ? [...new Set([...(previous?.steps || []), index])]
          : (previous?.steps || []).filter((n) => n !== index);
        const finished = (r.data.steps || []).every((_, i) =>
            steps.includes(i),
          ),
          wasDone = s.completions.some(
            (c) =>
              c.resource_id === r.id &&
              c.member_id === memberId &&
              c.period === p,
          );
        return {
          ...s,
          progress: [
            ...(s.progress || []).filter(
              (x) =>
                !(
                  x.resource_id === r.id &&
                  x.member_id === memberId &&
                  x.period === p
                ),
            ),
            { resource_id: r.id, member_id: memberId, period: p, steps },
          ],
          completions:
            finished && !wasDone
              ? [
                  ...s.completions,
                  {
                    resource_id: r.id,
                    member_id: memberId,
                    period: p,
                    stars: r.data.stars || 0,
                  },
                ]
              : s.completions,
          balances:
            finished && !wasDone
              ? s.balances.map((b) =>
                  b.id === memberId
                    ? {
                        ...b,
                        balance: String(
                          Number(b.balance) + (r.data.stars || 0),
                        ),
                      }
                    : b,
                )
              : s.balances,
        };
      },
    );
  }
  async function logout() {
    if (state?.pinSession) {
      await lockDisplay();
      return;
    }
    if (
      pending().length &&
      !confirm(
        "There are unsynced changes on this device. Signing out discards them. Export them from Preferences first if you want to keep a copy. Continue?",
      )
    )
      return;
    try {
      await request("/logout", "POST", {});
      clearPersonal();
      setState(null);
      setAuthenticated(false);
      setPage("today");
    } catch (e) {
      setError("Reconnect to sign out and invalidate this server session.");
    }
  }
  if (loading)
    return (
      <div className="loading">
        <span className="logo-mark">H•</span>
        <p>Getting your home ready…</p>
      </div>
    );
  if (!authenticated || !state)
    return (
      <>
        {error && (
          <div className="connection-error" role="alert">
            {error}
            <button onClick={() => location.reload()}>Retry connection</button>
          </div>
        )}
        <Auth
          setup={setup}
          googleConfigured={googleConfigured}
          onDone={async () => {
            setSetup(false);
            setError("");
            await refresh();
          }}
        />
      </>
    );
  const me = state.me,
    isAdult = !!me && me.role !== "child",
    isAdmin = me?.role === "admin",
    enabled = state.household.settings.modules,
    widgets = (me?.preferences?.widgets || [...MODULES]).filter((m) =>
      enabled.includes(m as Module),
    ),
    theme = me?.preferences?.theme || "signal";
  const member = (id?: string) => state.members.find((m) => m.id === id);
  const matches = (r: Resource) =>
    filter === "everyone" ||
    r.data.assignee === filter ||
    r.owner_id === filter ||
    r.data.participants?.includes(filter);
  const resources = state.resources.filter(
    (r) =>
      matches(r) &&
      (!search || r.data.title.toLowerCase().includes(search.toLowerCase())),
  );
  const items = (kind: string) => resources.filter((r) => r.kind === kind);
  const canEdit = (r: Resource) =>
    !r.id.startsWith("remote:") &&
    !!me &&
    (r.owner_id === me.id ||
      (r.visibility === "household" && (isAdult || r.kind === "list")));
  const done = (r: Resource) =>
    state.completions.some(
      (c) =>
        c.resource_id === r.id &&
        c.period === period(r, householdToday()) &&
        c.member_id ===
          (r.data.assignee || (filter !== "everyone" ? filter : me?.id)),
    );
  const create = (kind: string) => setEditor({ kind });
  const controls = (r: Resource) => (
    <div className="item-controls">
      {canEdit(r) && (
        <>
          <button
            className="quiet"
            onClick={() => setEditor({ kind: r.kind, item: r })}
          >
            Edit
          </button>
          <button className="quiet danger" onClick={() => remove(r)}>
            Delete
          </button>
        </>
      )}
    </div>
  );
  const checkedSteps = (r: Resource) =>
    (state.progress || []).find(
      (p) =>
        p.resource_id === r.id &&
        p.member_id ===
          (r.data.assignee || (filter !== "everyone" ? filter : me?.id)) &&
        p.period === period(r, householdToday()),
    )?.steps || [];
  const taskCard = (r: Resource) => (
    <article
      className={"panel task-card " + (done(r) ? "completed" : "")}
      key={r.id}
    >
      <div className="card-top">
        <span className="badge">
          {r.data.repeat === "once"
            ? "One time"
            : r.data.repeat === "weekly"
              ? "Weekly"
              : "Daily"}
        </span>
        <span className="star">✦ {r.data.stars || 0}</span>
      </div>
      <h3>{r.data.title}</h3>
      {r.data.assignee && member(r.data.assignee) && (
        <div className="assigned">
          <Avatar member={member(r.data.assignee)!} />
          {member(r.data.assignee)!.name}
        </div>
      )}
      {r.data.body && <p className="muted">{r.data.body}</p>}
      {r.kind === "routine" && (
        <div className="routine-steps">
          {r.data.steps?.map((step, i) => (
            <label className="check-row" key={i}>
              <input
                type="checkbox"
                checked={done(r) || checkedSteps(r).includes(i)}
                disabled={
                  busy ||
                  done(r) ||
                  !me ||
                  (me.role === "child" &&
                    !!r.data.assignee &&
                    r.data.assignee !== me.id)
                }
                onChange={(e) =>
                  perform(() => updateRoutineStep(r, i, e.target.checked))
                }
              />
              <span>{step}</span>
            </label>
          ))}
        </div>
      )}
      <button
        className={done(r) ? "complete-button" : "primary"}
        disabled={
          busy ||
          done(r) ||
          !me ||
          (me.role === "child" &&
            !!r.data.assignee &&
            r.data.assignee !== me.id) ||
          (r.kind === "routine" &&
            !done(r) &&
            checkedSteps(r).length !== (r.data.steps || []).length)
        }
        onClick={() => perform(() => complete(r))}
      >
        {done(r) ? "✓ Completed" : "Mark complete"}
      </button>
      {controls(r)}
    </article>
  );
  const listCard = (r: Resource) => (
    <article className="panel list-card" key={r.id}>
      <div className="section-heading">
        <div>
          <span className="kicker">
            {r.visibility === "private" ? "ONLY YOU" : "SHARED WITH HOUSEHOLD"}
          </span>
          <h3>{r.data.title}</h3>
        </div>
        <span className="count">
          {r.data.items?.filter((i) => i.done).length}/{r.data.items?.length}
        </span>
      </div>
      {r.data.items?.map((i) => (
        <label className="check-row" key={i.id}>
          <input
            type="checkbox"
            disabled={!canEdit(r) || busy}
            checked={i.done}
            onChange={() =>
              perform(() =>
                updateResource(r, {
                  ...r.data,
                  items: r.data.items!.map((x) =>
                    x.id === i.id ? { ...x, done: !x.done } : x,
                  ),
                }),
              )
            }
          />
          <span className={i.done ? "strike" : ""}>{i.text}</span>
          {canEdit(r) && (
            <button
              className="quiet"
              aria-label={"Remove " + i.text}
              onClick={() =>
                perform(() =>
                  updateResource(r, {
                    ...r.data,
                    items: r.data.items!.filter((x) => x.id !== i.id),
                  }),
                )
              }
            >
              ×
            </button>
          )}
        </label>
      ))}
      {canEdit(r) && (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            const value = newItems[r.id]?.trim();
            if (value)
              perform(async () => {
                await updateResource(r, {
                  ...r.data,
                  items: [
                    ...(r.data.items || []),
                    { id: uid(), text: value, done: false },
                  ],
                });
                setNewItems((s) => ({ ...s, [r.id]: "" }));
              });
          }}
        >
          <input
            aria-label={"Add item to " + r.data.title}
            placeholder="Add an item…"
            value={newItems[r.id] || ""}
            onChange={(e) =>
              setNewItems((s) => ({ ...s, [r.id]: e.target.value }))
            }
          />
          <button disabled={busy}>＋</button>
        </form>
      )}
      {controls(r)}
    </article>
  );
  const agenda = (limit?: number) => {
    const events = resources
      .filter((r) => ["event", "reminder"].includes(r.kind))
      .sort(
        (a, b) =>
          Date.parse(a.data.start || "") - Date.parse(b.data.start || ""),
      );
    return events.length ? (
      <div className="agenda">
        {events.slice(0, limit).map((r) => (
          <article className="agenda-row" key={r.id}>
            <div className="agenda-date">
              <strong>
                {new Date(
                  r.data.allDay ? r.data.date + "T12:00:00" : r.data.start!,
                ).getDate()}
              </strong>
              <span>
                {new Date(
                  r.data.allDay ? r.data.date + "T12:00:00" : r.data.start!,
                ).toLocaleDateString([], {
                  month: "short",
                })}
              </span>
            </div>
            <div className="agenda-detail">
              <span className="kicker">
                {r.data.allDay
                  ? "All day"
                  : new Date(r.data.start!).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                {r.data.location ? " · " + r.data.location : ""}
              </span>
              <h3>{r.data.title}</h3>
              <p>
                {r.data.participants
                  ?.map((id) => member(id)?.name)
                  .filter(Boolean)
                  .join(" · ") || "Household"}{" "}
                <span className="badge">
                  {r.data.delivery === "external"
                    ? "Connected calendar"
                    : "Household calendar"}
                </span>
              </p>
              {r.data.body && <p className="muted">{r.data.body}</p>}
            </div>
            {controls(r)}
          </article>
        ))}
      </div>
    ) : (
      <Empty
        title="A little breathing room"
        detail="Add appointments, family plans, or reminders to see them here."
        action={me ? () => create("event") : undefined}
      />
    );
  };
  function widget(module: string) {
    const count = items(kindFor[module]).length;
    return (
      <section
        className={"panel dashboard-widget widget-" + module}
        key={module}
      >
        <div className="section-heading">
          <div>
            <span className="kicker">
              {module === "calendar"
                ? "WHAT’S NEXT"
                : module === "chores"
                  ? "SHARE THE LOAD"
                  : module === "meals"
                    ? "AROUND THE TABLE"
                    : "YOUR HOUSEHOLD"}
            </span>
            <h2>{labels[module]}</h2>
          </div>
          <button className="quiet" onClick={() => setPage(module)}>
            Open ↗
          </button>
        </div>
        {module === "calendar" ? (
          agenda(3)
        ) : module === "vault" ? (
          <div className="vault-teaser">
            <span>⌑</span>
            <p>A separate, encrypted space for what’s on your mind.</p>
            <button onClick={() => setPage("vault")}>Open private space</button>
          </div>
        ) : module === "rewards" ? (
          <div className="balance-strip">
            {state!.members
              .filter((m) => m.role === "child")
              .map((m) => (
                <div key={m.id}>
                  <Avatar member={m} />
                  <span>{m.name}</span>
                  <strong>
                    ✦ {state!.balances.find((b) => b.id === m.id)?.balance || 0}
                  </strong>
                </div>
              ))}
            {!state!.members.some((m) => m.role === "child") && (
              <p className="muted">
                Add child profiles to start celebrating their progress.
              </p>
            )}
          </div>
        ) : module === "meals" ? (
          <div className="mini-meals">
            {items("meal")
              .filter((r) => r.data.date! < localDate())
              .slice(0, 3)
              .map((r) => (
                <div key={r.id}>
                  <span className="kicker">{r.data.date}</span>
                  <h3>{r.data.title}</h3>
                </div>
              ))}
            {!count && (
              <p className="muted">
                Plan a few dinners. Make the week a little easier.
              </p>
            )}
          </div>
        ) : (
          <div className="widget-summary">
            <strong>{String(count).padStart(2, "0")}</strong>
            <p>
              {module === "chores"
                ? "Jobs to share. Small things that make a difference."
                : module === "routines"
                  ? "A rhythm for mornings, evenings, and everything between."
                  : module === "lists"
                    ? "Shopping, packing, remembering. Keep it together."
                    : "Ideas, reminders, and thoughts worth keeping."}
            </p>
            {me && (isAdult || ["lists", "notes"].includes(module)) && (
              <button onClick={() => create(kindFor[module])}>
                ＋ Add {kindFor[module]}
              </button>
            )}
          </div>
        )}
      </section>
    );
  }
  return (
    <div className="app" data-theme={theme}>
      <aside className="sidebar">
        <a
          href="#"
          className="wordmark"
          onClick={(e) => {
            e.preventDefault();
            setPage("today");
          }}
        >
          <span className="logo-mark">
            H<span>•</span>
          </span>
          <span>
            HOME<span className="brand-sub">COMMAND CENTER</span>
          </span>
        </a>
        <div className="household-label">
          <span className="online-dot" />
          {state.household.name}
        </div>
        <nav aria-label="Main navigation">
          {["today", ...MODULES.filter((m) => enabled.includes(m))].map((m) => (
            <button
              key={m}
              className={page === m ? "nav-active" : ""}
              onClick={() => {
                setPage(m);
                setSearch("");
                setError("");
              }}
            >
              <span className="nav-icon">{icons[m]}</span>
              {labels[m]}
              {m === "chores" && items("chore").length > 0 && (
                <span className="nav-count">{items("chore").length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            className={page === "people" ? "nav-active" : ""}
            onClick={() => setPage("people")}
          >
            <span className="nav-icon">◎</span>Household{" "}
            <span className="nav-count">{state.members.length}</span>
          </button>
          {me && (
            <button
              className={page === "preferences" ? "nav-active" : ""}
              onClick={() => setPage("preferences")}
            >
              <span className="nav-icon">⚙</span>Preferences
            </button>
          )}
          <div className="profile">
            {me ? (
              <>
                <Avatar member={me} />
                <span>
                  {me.name}
                  <small>{me.role}</small>
                </span>
                <button
                  className="quiet"
                  aria-label="Sign out"
                  onClick={() => void logout()}
                >
                  ↗
                </button>
              </>
            ) : (
              <>
                <span className="logo-mark mini">⌂</span>
                <span>
                  Wall display<small>Shared household view</small>
                </span>
              </>
            )}
          </div>
        </div>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <span className="breadcrumbs">
            WORKSPACE <b>/</b> {labels[page]}
          </span>
          <div className="actions">
            <span className={"connection " + (offline ? "is-offline" : "")}>
              <i />
              {offline
                ? "Offline"
                : pending().length
                  ? "Changes pending"
                  : "Connected"}
            </span>
            {state.display ? (
              <button disabled={busy} onClick={() => setUnlock(true)}>
                Unlock profile
              </button>
            ) : me ? (
              <button
                onClick={() =>
                  perform(async () => {
                    if (pending().length)
                      throw new Error(
                        "Sync pending changes before switching to wall display.",
                      );
                    await lockDisplay();
                  })
                }
              >
                Wall display ↗
              </button>
            ) : null}
          </div>
        </header>
        <div className="page-heading">
          <div>
            <span className="kicker">
              {clock.toLocaleDateString([], {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </span>
            <h1>
              {page === "today" ? (
                <>
                  Home, <span>in sync.</span>
                </>
              ) : (
                labels[page]
              )}
            </h1>
            <p>
              {page === "today"
                ? "A clear view of the day. More room for life."
                : page === "people"
                  ? "Everyone has a place here."
                  : page === "preferences"
                    ? "Shape the command center around your household."
                    : "The everyday details, together in one place."}
            </p>
          </div>
          {page === "today" ? (
            <div className="clock">
              <strong>
                {clock.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </strong>
              <span>{state.household.name}</span>
            </div>
          ) : kindFor[page] &&
            me &&
            (isAdult || ["event", "note", "list"].includes(kindFor[page])) ? (
            <div className="actions">
              {page === "calendar" && (
                <button onClick={() => create("reminder")}>＋ Reminder</button>
              )}
              <button className="primary" onClick={() => create(kindFor[page])}>
                ＋ New {kindFor[page]}
              </button>
            </div>
          ) : null}
        </div>
        {notice && (
          <div role="status" className="toast">
            ✓ {notice}
          </div>
        )}
        {error && (
          <div role="alert" className="error">
            {error}
            <button
              className="quiet"
              onClick={() => setError("")}
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}
        {offline && (
          <div className="offline-banner">
            You’re viewing this trusted device’s saved data. Changes queue
            locally; calendar delivery, rewards redemption, account settings,
            and vault access need a connection.
          </div>
        )}
        {page !== "preferences" && page !== "vault" && (
          <div className="filterbar">
            <div className="member-filters">
              <button
                className={filter === "everyone" ? "selected" : ""}
                onClick={() => setFilter("everyone")}
              >
                Everyone
              </button>
              {state.members.map((m) => (
                <button
                  key={m.id}
                  className={filter === m.id ? "selected" : ""}
                  onClick={() => setFilter(m.id)}
                >
                  <Avatar member={m} />
                  {m.name}
                </button>
              ))}
            </div>
            {page !== "people" && (
              <input
                className="search"
                aria-label="Search items"
                placeholder="Search this space…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
          </div>
        )}
        {page === "today" && (
          <>
            <div className="overview-strip">
              <div>
                <span className="stat-label">UPCOMING PLANS</span>
                <strong>
                  {
                    resources.filter(
                      (r) =>
                        r.kind === "event" &&
                        Date.parse(r.data.start || "") >= Date.now(),
                    ).length
                  }
                  <span className="stat-dot purple" />
                </strong>
              </div>
              <div>
                <span className="stat-label">CHORES COMPLETED TODAY</span>
                <strong>
                  {items("chore").filter(done).length}
                  <small> / {items("chore").length}</small>
                </strong>
              </div>
              <div>
                <span className="stat-label">HOUSEHOLD STARS</span>
                <strong>
                  {state.balances.reduce((n, b) => n + Number(b.balance), 0)}
                  <span className="star">✦</span>
                </strong>
              </div>
              <div>
                <span className="stat-label">HOUSEHOLD MEMBERS</span>
                <strong>
                  {state.members.length}
                  <span className="stat-dot green" />
                </strong>
              </div>
            </div>
            <div className="dashboard-grid">
              {widgets.map(widget)}
              {!widgets.length && (
                <Empty
                  title="Your overview, your way"
                  detail="Enable modules and choose your dashboard widgets in Preferences."
                  action={me ? () => setPage("preferences") : undefined}
                />
              )}
            </div>
          </>
        )}
        {page === "calendar" && (
          <section className="panel">
            <div className="section-heading">
              <div className="actions">
                <button
                  aria-label="Previous period"
                  onClick={() => {
                    const d = new Date(calendarDate + "T12:00:00");
                    d.setDate(d.getDate() - (calendarView === "week" ? 7 : 1));
                    setCalendarDate(localDate(d));
                  }}
                >
                  ←
                </button>
                <input
                  aria-label="Calendar date"
                  type="date"
                  value={calendarDate}
                  onChange={(e) => setCalendarDate(e.target.value)}
                />
                <button
                  aria-label="Next period"
                  onClick={() => {
                    const d = new Date(calendarDate + "T12:00:00");
                    d.setDate(d.getDate() + (calendarView === "week" ? 7 : 1));
                    setCalendarDate(localDate(d));
                  }}
                >
                  →
                </button>
              </div>
              <div className="segmented">
                {["day", "week", "agenda"].map((v) => (
                  <button
                    key={v}
                    className={calendarView === v ? "selected" : ""}
                    onClick={() => setCalendarView(v)}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            {calendarView === "agenda" ? (
              agenda()
            ) : (
              <div
                className={
                  "calendar-grid " + (calendarView === "day" ? "single" : "")
                }
              >
                {Array.from(
                  { length: calendarView === "week" ? 7 : 1 },
                  (_, i) => {
                    const d = new Date(calendarDate + "T12:00:00");
                    if (calendarView === "week")
                      d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + i);
                    const date = localDate(d);
                    return (
                      <div
                        className={
                          "calendar-day " +
                          (date === localDate() ? "is-today" : "")
                        }
                        key={date}
                      >
                        <div className="calendar-day-label">
                          <span>
                            {d.toLocaleDateString([], { weekday: "short" })}
                          </span>
                          <strong>{d.getDate()}</strong>
                        </div>
                        {items("event")
                          .concat(items("reminder"))
                          .filter(
                            (r) =>
                              (r.data.allDay
                                ? r.data.date
                                : localDate(new Date(r.data.start!))) === date,
                          )
                          .map((r) => (
                            <button
                              className="calendar-event"
                              key={r.id}
                              onClick={() =>
                                canEdit(r)
                                  ? setEditor({ kind: r.kind, item: r })
                                  : notify(
                                      r.data.title +
                                        (r.data.body
                                          ? " · " + r.data.body
                                          : ""),
                                    )
                              }
                            >
                              <small>
                                {r.data.allDay
                                  ? "All day"
                                  : new Date(r.data.start!).toLocaleTimeString(
                                      [],
                                      { hour: "2-digit", minute: "2-digit" },
                                    )}
                              </small>
                              <strong>{r.data.title}</strong>
                              <span>
                                {r.data.participants
                                  ?.map((id) => member(id)?.name)
                                  .join(", ")}
                              </span>
                            </button>
                          ))}
                      </div>
                    );
                  },
                )}
              </div>
            )}
            <div className="integration-hint">
              <span className="badge">LOCAL CALENDAR</span> External providers
              are not connected. Your events are saved in this household.
            </div>
          </section>
        )}
        {["routines", "chores"].includes(page) && (
          <div className="cards-grid">
            {items(kindFor[page]).map(taskCard)}
            {!items(kindFor[page]).length && (
              <Empty
                title={
                  page === "routines"
                    ? "Build a daily rhythm"
                    : "Make the load a little lighter"
                }
                detail={
                  page === "routines"
                    ? "Create a sequence of small steps for a household member."
                    : "Add a job, assign a person, and choose how many stars it earns."
                }
                action={isAdult ? () => create(kindFor[page]) : undefined}
              />
            )}
          </div>
        )}
        {page === "meals" && (
          <div className="cards-grid">
            {items("meal")
              .sort((a, b) =>
                (a.data.date || "").localeCompare(b.data.date || ""),
              )
              .map((r) => (
                <article className="panel meal-card" key={r.id}>
                  <span className="kicker">
                    {new Date(r.data.date + "T12:00:00").toLocaleDateString(
                      [],
                      { weekday: "long", month: "short", day: "numeric" },
                    )}
                  </span>
                  <div className="meal-illustration">◒</div>
                  <h2>{r.data.title}</h2>
                  <p className="preserve">{r.data.body}</p>
                  <p className="muted preserve">{r.data.recipe}</p>
                  {controls(r)}
                </article>
              ))}
            {!items("meal").length && (
              <Empty
                title="What’s for dinner?"
                detail="Give the week a plan, with meals and preparation notes."
                action={isAdult ? () => create("meal") : undefined}
              />
            )}
          </div>
        )}
        {page === "lists" && (
          <div className="cards-grid">
            {items("list").map(listCard)}
            {!items("list").length && (
              <Empty
                title="Get it out of your head"
                detail="Create a private list or share one with the household."
                action={me ? () => create("list") : undefined}
              />
            )}
          </div>
        )}
        {page === "notes" && (
          <div className="cards-grid">
            {items("note").map((r) => (
              <article className="panel note-card" key={r.id}>
                <span className="kicker">
                  {r.visibility === "private"
                    ? "ONLY YOU"
                    : "SHARED WITH HOUSEHOLD"}
                </span>
                <h2>{r.data.title}</h2>
                <p className="preserve">{r.data.body}</p>
                <div className="note-meta">
                  {member(r.owner_id)?.name} ·{" "}
                  {new Date(r.updated_at).toLocaleDateString()}
                </div>
                {controls(r)}
              </article>
            ))}
            {!items("note").length && (
              <Empty
                title="A place for the little things"
                detail="Keep thoughts private or share a note with everyone."
                action={me ? () => create("note") : undefined}
              />
            )}
          </div>
        )}
        {page === "rewards" && (
          <>
            <div className="balance-cards">
              {state.members
                .filter((m) => m.role === "child" || m.id === me?.id)
                .map((m) => (
                  <div className="panel balance-card" key={m.id}>
                    <Avatar member={m} />
                    <span>{m.name}</span>
                    <strong>
                      ✦{" "}
                      {state.balances.find((b) => b.id === m.id)?.balance || 0}
                    </strong>
                    <small>available stars</small>
                  </div>
                ))}
            </div>
            <div className="cards-grid">
              {items("reward").map((r) => (
                <article className="panel reward-card" key={r.id}>
                  <span className="reward-symbol">✦</span>
                  <h2>{r.data.title}</h2>
                  <p>{r.data.body}</p>
                  <div className="reward-bottom">
                    <strong>{r.data.cost} stars</strong>
                    <button
                      className="primary"
                      disabled={!me || busy || offline}
                      onClick={() => {
                        const memberId =
                          filter !== "everyone" ? filter : me?.id;
                        if (
                          confirm(
                            "Redeem this reward for " +
                              (member(memberId)?.name || "you") +
                              "?",
                          )
                        )
                          perform(() =>
                            mutate("/resources/" + r.id + "/redeem", "POST", {
                              memberId,
                            }),
                          );
                      }}
                    >
                      Redeem
                    </button>
                  </div>
                  {controls(r)}
                </article>
              ))}
              {!items("reward").length && (
                <Empty
                  title="Something to look forward to"
                  detail="Adults can create rewards that children redeem using earned stars."
                  action={isAdult ? () => create("reward") : undefined}
                />
              )}
            </div>
            <section className="panel">
              <h2>Redemption history</h2>
              {state.redemptions.length ? (
                state.redemptions.map((r) => (
                  <div className="setting-row" key={r.id}>
                    <div>
                      <strong>{r.title}</strong>
                      <p className="fine">
                        {member(r.member_id)?.name} · {r.cost} stars
                      </p>
                    </div>
                    {r.fulfilled ? (
                      <span className="badge">Fulfilled</span>
                    ) : isAdult ? (
                      <button
                        onClick={() =>
                          perform(() =>
                            mutate("/redemptions/" + r.id, "PATCH", {}),
                          )
                        }
                      >
                        Mark fulfilled
                      </button>
                    ) : (
                      <span className="badge">Waiting for an adult</span>
                    )}
                  </div>
                ))
              ) : (
                <p className="muted">Redeemed rewards will appear here.</p>
              )}
            </section>
          </>
        )}
        {page === "vault" &&
          (me && !offline ? (
            <Vault key={me.id} />
          ) : (
            <Empty
              title={
                me
                  ? "Reconnect to open your vault"
                  : "A personal space needs a personal profile"
              }
              detail={
                me
                  ? "Vault content is never cached on this device."
                  : "Unlock your profile first. The vault then needs its separate password."
              }
              action={!me ? () => setUnlock(true) : undefined}
            />
          ))}
        {page === "preferences" && me && (
          <Preferences
            key={me.id}
            state={state}
            refresh={refresh}
            notify={notify}
          />
        )}
        {page === "people" && (
          <div className="cards-grid">
            {state.members.map((m) => (
              <article className="panel person-card" key={m.id}>
                <Avatar member={m} />
                <h2>{m.name}</h2>
                <span className="badge">{m.role}</span>
                <p className="muted">
                  {m.has_pin ? "PIN access enabled" : "PIN not configured"}
                </p>
                {state.display && m.has_pin && (
                  <button
                    onClick={() => {
                      setUnlockMember(m.id);
                      setUnlock(true);
                    }}
                  >
                    Open with PIN
                  </button>
                )}
              </article>
            ))}
            {isAdult && (
              <Empty
                title="Make room for everyone"
                detail="Invite another member or create a parent-managed child profile in Preferences."
                action={() => setPage("preferences")}
              />
            )}
          </div>
        )}
        <footer>
          <span>HOME / COMMAND CENTER</span>
          <span>Made for the everyday.</span>
        </footer>
      </main>
      {editor && (
        <Editor
          kind={editor.kind}
          item={editor.item}
          members={state.members}
          onClose={() => setEditor(null)}
          onSave={saveResource}
        />
      )}
      {reauth && (
        <Reauthentication
          onCancel={cancelReauth}
          onDone={() => {
            reauthWait.current?.resolve();
            reauthWait.current = null;
            setReauth(false);
            void refresh();
          }}
        />
      )}
      {accountLogin && (
        <div className="modal-backdrop">
          <Auth
            setup={false}
            googleConfigured={googleConfigured}
            onCancel={() => setAccountLogin(false)}
            onDone={async () => {
              clearPersonal();
              await refresh();
            }}
          />
        </div>
      )}
      {unlock && (
        <div className="modal-backdrop">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="unlock-title"
            className="panel unlock-panel"
          >
            <div className="section-heading">
              <h2 id="unlock-title">Your personal space</h2>
              <button
                aria-label="Close unlock"
                onClick={() => {
                  setUnlock(false);
                  setPin("");
                }}
              >
                ×
              </button>
            </div>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                setBusy(true);
                setError("");
                void request("/unlock", "POST", { memberId: unlockMember, pin })
                  .then(async () => {
                    forget();
                    setUnlock(false);
                    setPin("");
                    await refresh();
                  })
                  .catch((e) => setError(e.message))
                  .finally(() => setBusy(false));
              }}
            >
              <label>
                Profile
                <select
                  required
                  value={unlockMember}
                  onChange={(e) => setUnlockMember(e.target.value)}
                >
                  <option value="">Choose your name</option>
                  {state.members
                    .filter((m) => m.has_pin)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                PIN
                <input
                  autoFocus
                  required
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{6,10}"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                />
              </label>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <button className="primary" disabled={busy}>
                Unlock profile
              </button>
              <p className="fine">
                No PIN yet? Sign in using your account and set one in
                Preferences.
              </p>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setUnlock(false);
                  setPin("");
                  setAccountLogin(true);
                }}
              >
                Use email & password instead
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
if ("serviceWorker" in navigator && window.isSecureContext)
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
