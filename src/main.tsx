import { RecoveryNotices } from "./Recovery";
import Logo from "./Logo";
import { themeVariables, getTheme } from "./themes";
import { memberTheme } from "../server/theme-ids.mjs";
import WallDisplay from "./WallDisplay";
import ChildView from "./ChildView";
import { covers, isFor, plannedOn, todayEntries } from "./today";
import MemberAvatar from "./MemberAvatar";
import { EmojiTile, Pill } from "./SharedComponents";
import PageHeader from "./PageHeader";
import PhoneDock from "./PhoneDock";
import Menu from "./Menu";
import ConfirmDialog, { ask } from "./ConfirmDialog";
import { FirstSetup, LaterSetup } from "./Setup";
import ItemMenu from "./ItemMenu";
import RoutineCard from "./RoutineCard";
import Chores from "./Chores";
import CalendarPage from "./CalendarPage";
import MealPlanner from "./MealPlanner";
import ListCard from "./ListCard";
import Rewards from "./Rewards";
import HabitsPage from "./HabitsPage";
import PackagesPage from "./PackagesPage";
import { statusOf } from "./packages";
import { weekStart, type View } from "./calendar";
import Overview from "./Overview";
import type { Weather } from "./weather";
import { moduleEmoji, emojiFor } from "./emoji";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Auth from "./Auth";
import Household from "./Household";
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
  demoActive,
} from "./api";
import {
  DEFAULT_WIDGETS,
  MODULES,
  showsPictures,
  MODULE_LABELS,
  type Bootstrap,
  type Resource,
  type ResourceData,
  type Member,
  type Module,
} from "./types";
import "./style.css";
import "./theme-tokens.css";
import "./mockup-shell.css";
import "./shared-components.css";
import "./hub-pages.css";
import "./setup.css";
import "./habits.css";
import "./recovery.css";
import "./packages.css";
import "./child-view.css";
import "./touch.css";
const labels: Record<string, string> = {
  today: "Overview",
  ...MODULE_LABELS,
  preferences: "Preferences",
  people: "Household",
};
const descriptions: Record<string, string> = {
  calendar: "Family plans and connected calendars",
  routines: "Step-by-step routines for mornings and evenings",
  chores: "Who does what, with stars for each job",
  habits: "Small things you do for yourself, private unless you share them",
  meals: "Plan the week’s meals together",
  lists: "Shared and private lists",
  packages: "What is on its way, and who it is for",
  rewards: "Earn stars from chores and routines, swap them for rewards",
  notes: "Household notes, shared or private",
  vault: "Encrypted on this device. Not even admins can read it.",
  people: "Members, invitations, PINs and signed-in devices",
  preferences: "Your view, and household settings for admins",
};
const icons = moduleEmoji;
const kindFor: Record<string, string> = {
  calendar: "event",
  routines: "routine",
  chores: "chore",
  meals: "meal",
  lists: "list",
  rewards: "reward",
  notes: "note",
  packages: "package",
};
function period(r: Resource, date: string) {
  if (r.data.repeat === "once") return "once";
  if (r.data.repeat === "weekly") return weekStart(date);
  return date;
}
const Avatar = MemberAvatar;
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
/** This browser remembers a collapsed left menu. */
const SIDEBAR_KEY = "hcc-sidebar";
/** A phone on its side: wide enough for the menu, but with little height. */
const SHORT_SCREEN = "(min-width: 761px) and (max-height: 500px)";
function sidebarIsCompact() {
  if (matchMedia(SHORT_SCREEN).matches) return true;
  if (demoActive()) return false;
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "compact";
  } catch {
    return false;
  }
}
function App() {
  const [state, setState] = useState<Bootstrap | null>(null),
    // A theme being tried in Preferences; shown everywhere until kept or cancelled.
    [previewTheme, setPreviewTheme] = useState<string | null>(null),
    [loginTheme, setLoginTheme] = useState<string | undefined>(),
    [weather, setWeather] = useState<Weather | null>(null),
    [compact, setCompact] = useState(sidebarIsCompact),
    [setup, setSetup] = useState(false),
    // An invitation opened in a tab that already shows the app reloads nothing.
    [invited, setInvited] = useState(location.hash),
    [googleConfigured, setGoogleConfigured] = useState(false),
    [loading, setLoading] = useState(true),
    [authenticated, setAuthenticated] = useState(false),
    [page, setPage] = useState("today"),
    // A child left the picture view for the normal pages.
    [plain, setPlain] = useState(false),
    [filter, setFilter] = useState("everyone"),
    [editor, setEditor] = useState<{
      kind: string;
      item?: Resource;
      preset?: Partial<ResourceData>;
    } | null>(null),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [offline, setOffline] = useState(!navigator.onLine),
    [busy, setBusy] = useState(false),
    [unlock, setUnlock] = useState(false),
    [pin, setPin] = useState(""),
    [unlockMember, setUnlockMember] = useState(""),
    // The chore tapped on the locked board, which the PIN is for.
    [boardChore, setBoardChore] = useState<Resource | null>(null),
    // Something was finished on a wall screen: lock sooner than usual.
    [finished, setFinished] = useState(false),
    [clock, setClock] = useState(new Date()),
    [calendarDate, setCalendarDate] = useState(""),
    [calendarView, setCalendarView] = useState<View>("week");
  const [mealDate, setMealDate] = useState(""),
    [search, setSearch] = useState("");
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const notify = (s: string) => {
    setNotice(s);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 6000);
  };
  const epoch = useRef(0),
    lockPending = useRef(false),
    viewIdentity = useRef<string | null>(null);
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
  function clearPersonalView() {
    epoch.current++;
    cancelReauth();
    setSearch("");
    setFilter("everyone");
    setPlain(false);
    setUnlockMember("");
    setBoardChore(null);
    setFinished(false);
    setNotice("");
    setError("");
    setEditor(null);
    setPage("today");
    setUnlock(false);
    setPin("");
    setAccountLogin(false);
  }
  function clearPersonal() {
    clearPersonalView();
    viewIdentity.current = null;
    forget();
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
    let generation = epoch.current;
    try {
      if (lockPending.current) {
        await request("/display", "POST", {});
        lockPending.current = false;
        setError("");
      }
      const data = await request<Bootstrap>("/bootstrap");
      if (generation !== epoch.current) return;
      const identity = `${data.sessionKind}:${data.me?.id || "display"}`;
      if (viewIdentity.current && viewIdentity.current !== identity) {
        clearPersonalView();
        generation = epoch.current;
      }
      viewIdentity.current = identity;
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
        clearPersonal();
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
          theme?: string;
        }>("/status");
        setLoginTheme(s.theme);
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
    const off = () => {
      epoch.current++;
      setOffline(true);
      setState((current) => (current ? sharedSnapshot(current) : current));
      setEditor(null);
      setSearch("");
      cancelReauth();
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    const query = matchMedia(SHORT_SCREEN),
      update = () => setCompact(sidebarIsCompact());
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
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
  useEffect(() => {
    // The network is fine but the server was away: look for it again.
    if (!authenticated || !offline || demoActive()) return;
    const timer = setInterval(() => {
      if (!document.hidden && navigator.onLine)
        void request("/status")
          .then(refresh)
          .catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [authenticated, offline]);
  useDisplayRelock(
    !!state?.pinSession,
    state?.sessionExpiresAt,
    lockDisplay,
    finished ? 30000 : undefined,
  );
  // Someone walked away from the PIN question: show the wall screen again.
  useDisplayRelock(
    !!state?.display && (unlock || accountLogin),
    null,
    async () => {
      setUnlock(false);
      setAccountLogin(false);
      setBoardChore(null);
      setPin("");
      setError("");
    },
    2 * 60000,
  );
  useEffect(() => {
    const changed = () => setInvited(location.hash);
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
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
    shares: Record<string, "view" | "edit"> = {},
  ) {
    if (!editor || !state?.me) return;
    const item = editor.item,
      id = item?.id || uid();
    const body = item
      ? { data, visibility, shares, version: item.version }
      : { id, kind: editor.kind, data, visibility, shares };
    await mutate(
      item ? "/resources/" + id : "/resources",
      item ? "PATCH" : "POST",
      body,
      (s) => ({
        ...s,
        resources: item
          ? s.resources.map((r) =>
              r.id === id
                ? { ...r, data, visibility, shares, version: r.version + 1 }
                : r,
            )
          : [
              {
                id,
                kind: editor.kind,
                owner_id: s.me!.id,
                visibility,
                shares,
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
  async function remove(r: Resource) {
    if (
      await ask({
        title: `Delete “${r.data.title}”?`,
        body:
          (r.visibility === "household"
            ? "It disappears for everyone in the household, and"
            : "It disappears, and") +
          " you can’t bring it back." +
          (["chore", "routine"].includes(r.kind)
            ? " Stars already earned stay."
            : ""),
        action: "Delete",
        danger: true,
      })
    )
      perform(() =>
        mutate("/resources/" + r.id, "DELETE", {}, (s) => ({
          ...s,
          resources: s.resources.filter((x) => x.id !== r.id),
        })),
      );
  }
  function lockSoon() {
    if (!state?.pinSession) return;
    setFinished(true);
    notify("Done. This screen locks after 30 seconds without a touch.");
  }
  /** Opens a profile with its PIN. For a chore tapped on the board, the PIN
   *  finishes that chore and locks the screen again. */
  async function unlockProfile() {
    const chore = boardChore,
      memberId = unlockMember;
    setBusy(true);
    setError("");
    try {
      await request("/unlock", "POST", { memberId, pin });
      if (!chore) {
        forget();
        setUnlock(false);
        setPin("");
        await refresh();
        return;
      }
      let failed = "";
      try {
        await request("/resources/" + chore.id + "/complete", "POST", {
          memberId: chore.data.assignee || memberId,
          date: householdToday(),
        });
      } catch (e) {
        failed = (e as Error).message;
      }
      await lockDisplay();
      if (failed) {
        setBoardChore(chore);
        setUnlockMember(memberId);
        setUnlock(true);
        setError(failed);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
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
            local_date: date,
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
    lockSoon();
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
                    local_date: date,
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
    const before = state?.progress?.find(
      (x) =>
        x.resource_id === r.id && x.member_id === memberId && x.period === p,
    )?.steps;
    if (
      checked &&
      (r.data.steps || []).every((_, i) => i === index || before?.includes(i))
    )
      lockSoon();
  }
  useEffect(() => {
    if (!authenticated) return;
    const load = () =>
      request<Weather>("/weather")
        .then(setWeather)
        .catch(() => setWeather(null));
    void load();
    const timer = setInterval(load, 15 * 60 * 1000);
    return () => clearInterval(timer);
  }, [authenticated, state?.household.settings.weather?.label]);
  async function logout() {
    if (state?.pinSession) {
      await lockDisplay();
      return;
    }
    if (
      pending().length &&
      !(await ask({
        title: "Sign out and lose unsynced changes?",
        body: "Some changes on this device have not reached the server yet. To keep a copy, cancel and export them from Preferences first.",
        action: "Sign out",
        danger: true,
      }))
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
        <Logo />
        <p>Getting your home ready…</p>
      </div>
    );
  if (setup)
    return (
      <FirstSetup
        onDone={async () => {
          setSetup(false);
          setError("");
          await refresh();
        }}
      />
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
          key={invited}
          theme={loginTheme}
          googleConfigured={googleConfigured}
          onDone={async () => {
            setError("");
            await refresh();
          }}
        />
      </>
    );
  const opened = new URLSearchParams(location.hash.replace(/^#/, "")),
    resetting = opened.has("reset");
  if (resetting || opened.has("invite"))
    return (
      <section className="auth-card stack">
        <h1>
          {resetting
            ? "Password reset link"
            : "Invitation for a new household member"}
        </h1>
        <p>
          You are signed in as {state.me?.name || "a shared display"}. Open the{" "}
          {resetting
            ? "link on the device of the person it is for"
            : "invitation on the new member's device"}
          , or sign out here to continue.
        </p>
        <button onClick={() => void logout()}>
          {resetting
            ? "Sign out to use the link"
            : "Sign out to accept invitation"}
        </button>
        <button
          onClick={() => {
            history.replaceState(null, "", location.pathname);
            setPage("people");
          }}
        >
          Return to household
        </button>
      </section>
    );
  const me = state.me,
    isAdult = !!me && me.role !== "child",
    isAdmin = me?.role === "admin",
    enabled = state.household.settings.modules.filter(
      (m) => !state.me?.allowed_modules || state.me.allowed_modules.includes(m),
    ),
    widgets = (me?.preferences?.widgets || DEFAULT_WIDGETS).filter(
      // Habits are never part of the data the Overview is made from.
      (m) => m !== "habits" && enabled.includes(m as Module),
    ),
    theme = getTheme(
      previewTheme ||
        memberTheme(me, state.household.settings) ||
        state.deviceTheme ||
        state.household.settings.theme,
    ).id;
  // On a wall screen, leaving a PIN session locks the screen again.
  const signOutLabel = state.pinSession ? "Lock" : "Sign out";
  const member = (id?: string) => state.members.find((m) => m.id === id);
  // Pages about people's items. Elsewhere a chosen person must not hide items.
  const hasChips = [
      "today",
      "calendar",
      "routines",
      "chores",
      "lists",
      "packages",
      "notes",
      "rewards",
    ].includes(page),
    hasSearch = hasChips || page === "meals";
  const matches = (r: Resource) =>
    !hasChips ||
    filter === "everyone" ||
    // Rewards belong to the household; the chip picks who redeems them.
    r.kind === "reward" ||
    isFor(r, filter);
  const resources = state.resources.filter(
    (r) =>
      matches(r) &&
      (!hasSearch ||
        !search ||
        r.data.title.toLowerCase().includes(search.toLowerCase())),
  );
  const items = (kind: string) => resources.filter((r) => r.kind === kind);
  const canEdit = (r: Resource) =>
    !r.id.startsWith("remote:") &&
    !!me &&
    (r.owner_id === me.id ||
      r.shares?.[me.id] === "edit" ||
      (r.visibility === "household" && (isAdult || r.kind === "list")));
  const done = (r: Resource) =>
    state.completions.some(
      (c) =>
        covers(c, r, householdToday()) &&
        c.member_id ===
          (r.data.assignee || (filter !== "everyone" ? filter : me?.id)),
    );
  const create = (kind: string, preset?: Partial<ResourceData>) =>
    setEditor({ kind, preset });
  const canCreate = (kind: string) =>
    !!me &&
    (isAdult ||
      ["event", "reminder", "note", "list", "package"].includes(kind)) &&
    enabled.some(
      (m) => kindFor[m] === kind || (kind === "reminder" && m === "calendar"),
    );
  const addOptions = [
    { kind: "event", label: "Event", emoji: icons.calendar },
    { kind: "reminder", label: "Reminder", emoji: "🔔" },
    { kind: "chore", label: "Chore", emoji: icons.chores },
    { kind: "routine", label: "Routine", emoji: icons.routines },
    { kind: "meal", label: "Meal", emoji: icons.meals },
    { kind: "list", label: "List", emoji: icons.lists },
    { kind: "note", label: "Note", emoji: icons.notes },
    { kind: "package", label: "Package", emoji: icons.packages },
  ].filter((o) => canCreate(o.kind));
  const canComplete = (r: Resource) =>
    !!me &&
    !(me.role === "child" && !!r.data.assignee && r.data.assignee !== me.id);
  const leftToday = todayEntries(
      { ...state, resources: state.resources.filter(matches) },
      clock,
    ).filter(
      // A package that has arrived leaves nothing to do.
      ({ resource: r }) => r.kind !== "package" || statusOf(r) !== "delivered",
    ).length,
    description =
      page === "today"
        ? (leftToday
            ? `${leftToday} thing${leftToday === 1 ? "" : "s"} left today`
            : "All done for today") +
          " · " +
          clock.toLocaleDateString([], {
            weekday: "long",
            day: "numeric",
            month: "long",
          })
        : descriptions[page] || "";
  const checkedSteps = (r: Resource) =>
    (state.progress || []).find(
      (p) =>
        p.resource_id === r.id &&
        p.member_id ===
          (r.data.assignee || (filter !== "everyone" ? filter : me?.id)) &&
        p.period === period(r, householdToday()),
    )?.steps || [];
  const itemMenu = (r: Resource) =>
    canEdit(r) && (
      <ItemMenu
        title={r.data.title}
        onEdit={() => setEditor({ kind: r.kind, item: r })}
        onDelete={() => remove(r)}
      />
    );
  const routineCard = (r: Resource) => (
    <RoutineCard
      key={r.id}
      routine={r}
      person={member(r.data.assignee)}
      steps={checkedSteps(r)}
      done={done(r)}
      overdue={todayEntries(state, clock).some(
        (entry) => entry.resource.id === r.id && entry.overdue,
      )}
      notToday={!plannedOn(r, householdToday())}
      disabled={busy || !canComplete(r)}
      onStep={(i, checked) => perform(() => updateRoutineStep(r, i, checked))}
      onFinish={() => perform(() => complete(r))}
    >
      {itemMenu(r)}
    </RoutineCard>
  );
  const sharing = (r: Resource) =>
    r.visibility === "household"
      ? "Shared"
      : r.owner_id !== me?.id
        ? "Shared with you"
        : Object.keys(r.shares || {}).length
          ? "Selected people"
          : "Private";
  function widget(module: string) {
    return (
      <section
        className="panel overview-card"
        data-module={module}
        key={module}
      >
        <div className="card-head">
          <EmojiTile>{icons[module]}</EmojiTile>
          <h2>{labels[module]}</h2>
          <button
            className="round-button"
            aria-label={"Open " + labels[module]}
            title={"Open " + labels[module]}
            onClick={() => setPage(module)}
          >
            →
          </button>
        </div>
        {module === "vault" ? (
          <div className="vault-teaser">
            <span>⌑</span>
            <p>A separate, encrypted space for what’s on your mind.</p>
            <button onClick={() => setPage("vault")}>Open private space</button>
          </div>
        ) : (
          <div className="widget-summary">
            <div className="widget-items">
              {items(kindFor[module])
                .filter((r) => plannedOn(r, householdToday()))
                .slice(0, 3)
                .map((r) => (
                  <p key={r.id}>
                    <strong>
                      <span className="item-emoji" aria-hidden="true">
                        {emojiFor(r)}
                      </span>{" "}
                      {r.data.title}
                    </strong>
                    {member(r.data.assignee || r.owner_id) && (
                      <span
                        className="widget-face"
                        title={member(r.data.assignee || r.owner_id)!.name}
                      >
                        <Avatar
                          member={member(r.data.assignee || r.owner_id)!}
                        />
                      </span>
                    )}
                  </p>
                ))}
            </div>
            <p>
              {module === "routines"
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
  // A PIN session or a locked screen cannot change these settings.
  if (state.setup && state.sensitiveAccess && !offline)
    return (
      <div
        className="app setup-app"
        data-mode="hub"
        data-theme={theme}
        style={themeVariables(theme)}
      >
        <LaterSetup state={state} refresh={refresh} />
        <ConfirmDialog />
      </div>
    );
  if (state.display && !unlock && !accountLogin)
    return (
      <WallDisplay
        state={state}
        weather={weather}
        refresh={refresh}
        unlock={(memberId, chore) => {
          setError("");
          setBoardChore(chore || null);
          setUnlockMember(memberId || "");
          setUnlock(true);
        }}
      />
    );
  // The picture view is about chores and routines, so it needs one of them.
  const pictures =
    showsPictures(me) &&
    (enabled.includes("chores") || enabled.includes("routines"));
  if (me && pictures && !plain && page === "today")
    return (
      <div
        className="app child-app"
        data-mode="hub"
        data-theme={theme}
        style={themeVariables(theme)}
      >
        <ChildView
          state={state}
          me={member(me.id) || me}
          clock={clock}
          busy={busy}
          message={notice}
          error={error}
          leaveLabel={signOutLabel}
          stepsOf={checkedSteps}
          onStep={(r, i, checked) =>
            perform(() => updateRoutineStep(r, i, checked))
          }
          onDone={(r) => perform(() => complete(r))}
          onMore={() => {
            setError("");
            setPlain(true);
          }}
          onLeave={() => void logout()}
        />
        <ConfirmDialog />
      </div>
    );
  return (
    <div
      className="app"
      data-mode="hub"
      data-theme={theme}
      style={themeVariables(theme)}
    >
      <aside className={`sidebar ${compact ? "is-compact" : ""}`}>
        <button
          className="sidebar-toggle"
          aria-expanded={!compact}
          aria-label={compact ? "Expand menu" : "Collapse menu"}
          title={compact ? "Expand menu" : "Collapse menu"}
          onClick={() => {
            setCompact(!compact);
            try {
              // On a short screen the choice is only for now.
              if (!demoActive() && !matchMedia(SHORT_SCREEN).matches)
                localStorage.setItem(SIDEBAR_KEY, compact ? "full" : "compact");
            } catch {
              // Storage is blocked: the choice lasts until the page reloads.
            }
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d={compact ? "M6 3l5 5-5 5" : "M10 3L5 8l5 5"} />
          </svg>
        </button>
        <a
          href="#"
          className="wordmark"
          onClick={(e) => {
            e.preventDefault();
            setPage("today");
          }}
        >
          <Logo />
          <span>
            HOME<span className="brand-sub">COMMAND CENTER</span>
          </span>
        </a>
        <div className="household-label">
          <span className="online-dot" />
          <span>
            {state.household.name}
            <small>
              {state.members.length}{" "}
              {state.members.length === 1 ? "member" : "members"}
            </small>
          </span>
        </div>
        <nav aria-label="Main navigation">
          {["today", ...MODULES.filter((m) => enabled.includes(m))].map((m) => (
            <button
              key={m}
              data-module={m}
              className={page === m ? "nav-active" : ""}
              title={compact ? labels[m] : undefined}
              onClick={() => {
                setPage(m);
                setSearch("");
                setError("");
              }}
            >
              <span className="nav-icon" aria-hidden="true">
                {icons[m]}
              </span>
              <span className="nav-label">{labels[m]}</span>
              {m === "chores" && items("chore").length > 0 && (
                <span className="nav-count">{items("chore").length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            className={page === "people" ? "nav-active" : ""}
            title={compact ? "Household" : undefined}
            onClick={() => setPage("people")}
          >
            <span className="nav-icon" aria-hidden="true">
              {icons.people}
            </span>
            <span className="nav-label">Household</span>{" "}
            <span className="nav-count">{state.members.length}</span>
          </button>
          {me && (
            <button
              className={page === "preferences" ? "nav-active" : ""}
              title={compact ? "Preferences" : undefined}
              onClick={() => setPage("preferences")}
            >
              <span className="nav-icon" aria-hidden="true">
                {icons.preferences}
              </span>
              <span className="nav-label">Preferences</span>
            </button>
          )}
          <div className="profile">
            {me ? (
              <>
                <button
                  className="profile-link"
                  title={`${me.name}: your preferences`}
                  onClick={() => setPage("preferences")}
                >
                  <Avatar member={member(me.id) || me} />
                  <span>
                    <strong className="profile-name">{me.name}</strong>
                    <small>{me.role}</small>
                  </span>
                </button>
                <button
                  className="sign-out"
                  aria-label={signOutLabel}
                  title={signOutLabel}
                  onClick={() => void logout()}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    {state.pinSession ? (
                      <path d="M5 9h10v8H5zM7 9V6.5a3 3 0 0 1 6 0V9" />
                    ) : (
                      <path d="M11 3H4v14h7M8 10h9M13.5 6.5 17 10l-3.5 3.5" />
                    )}
                  </svg>
                </button>
              </>
            ) : (
              <>
                <Logo className="mini" />
                <span>
                  Wall display<small>Shared household view</small>
                </span>
              </>
            )}
          </div>
        </div>
      </aside>
      <main className="workspace" data-module={page}>
        <PageHeader
          emoji={icons[page]}
          title={
            page === "today"
              ? `Hi ${me?.name.split(" ")[0] || "there"}`
              : labels[page]
          }
          description={description}
          status={
            offline
              ? "Offline"
              : pending().length
                ? "Changes pending"
                : "Synced"
          }
          chips={
            hasChips
              ? {
                  members: state.members,
                  selected: filter,
                  onSelect: setFilter,
                  onAdd: isAdmin ? () => setPage("people") : undefined,
                }
              : undefined
          }
          search={
            hasSearch ? { value: search, onChange: setSearch } : undefined
          }
        >
          {state.display && (
            <button disabled={busy} onClick={() => setUnlock(true)}>
              Unlock profile
            </button>
          )}
          {page === "people" && isAdmin && (
            <button
              className="primary"
              onClick={() => {
                const form = document.getElementById("invite-member");
                form?.scrollIntoView({ block: "center" });
                form?.querySelector("select")?.focus({ preventScroll: true });
              }}
            >
              ＋ Invite
            </button>
          )}
          {page === "calendar" && canCreate("reminder") && (
            <button onClick={() => create("reminder")}>＋ Reminder</button>
          )}
          {kindFor[page] && canCreate(kindFor[page]) && (
            <button className="primary" onClick={() => create(kindFor[page])}>
              {page === "meals" ? "＋ Plan a meal" : "＋ New " + kindFor[page]}
            </button>
          )}
          {page === "today" && pictures && (
            <button onClick={() => setPlain(false)}>Big pictures</button>
          )}
          {page === "today" && addOptions.length > 0 && (
            <Menu label="＋ Add" options={addOptions} onPick={create} />
          )}
        </PageHeader>
        {notice && (
          <div role="status" className="toast">
            ✓ {notice}
          </div>
        )}
        {error && !editor && (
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
        {me && state.recovery && !offline && (
          <RecoveryNotices
            memberId={me.id}
            recovery={state.recovery}
            refresh={refresh}
            openPreferences={() => {
              setPage("preferences");
              requestAnimationFrame(() =>
                document.getElementById("recovery-code")?.scrollIntoView(),
              );
            }}
            onError={setError}
          />
        )}
        {page === "today" && state.backupProblem && (
          <div role="alert" className="error">
            Backups need attention. {state.backupProblem}
            <button className="quiet" onClick={() => setPage("preferences")}>
              Open Preferences
            </button>
          </div>
        )}
        {page === "today" && (
          <Overview
            state={state}
            resources={resources}
            filter={filter}
            clock={clock}
            weather={weather}
            widgets={widgets}
            busy={busy}
            open={setPage}
            openItem={(r) => {
              if (r.kind === "chore" || r.kind === "routine")
                return setPage(r.kind + "s");
              if (r.kind === "package") return setPage("packages");
              setCalendarView("day");
              setCalendarDate(householdToday());
              setPage("calendar");
            }}
            create={isAdult ? create : undefined}
            complete={(r) => perform(() => complete(r))}
            canComplete={canComplete}
            extra={widget}
          />
        )}
        {page === "calendar" && (
          <CalendarPage
            state={state}
            resources={resources}
            clock={clock}
            view={calendarView}
            date={calendarDate || householdToday()}
            onView={setCalendarView}
            onDate={setCalendarDate}
            canEdit={canEdit}
            onEdit={(r) => setEditor({ kind: r.kind, item: r })}
            onDelete={remove}
            onPeople={async (r, participants) => {
              await request("/events/people", "PUT", {
                eventId: r.id,
                participants,
              });
              await refresh();
              notify("People saved.");
            }}
            onConnect={
              state.sensitiveAccess ? () => setPage("preferences") : undefined
            }
          />
        )}
        {page === "routines" && items("routine").length > 0 && (
          <div className="page-columns">
            {items("routine").map(routineCard)}
          </div>
        )}
        {page === "chores" && items("chore").length > 0 && (
          <Chores
            state={state}
            resources={resources}
            filter={filter}
            clock={clock}
            busy={busy}
            canComplete={canComplete}
            complete={(r) => perform(() => complete(r))}
            menu={itemMenu}
          />
        )}
        {["routines", "chores"].includes(page) &&
          !items(kindFor[page]).length && (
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
        {page === "meals" && (
          <MealPlanner
            meals={items("meal")}
            today={householdToday()}
            date={mealDate || householdToday()}
            onDate={setMealDate}
            canEdit={canEdit}
            onPlan={
              canCreate("meal") ? (preset) => create("meal", preset) : undefined
            }
            onEdit={(r) => setEditor({ kind: r.kind, item: r })}
            onDelete={remove}
          />
        )}
        {page === "lists" && items("list").length > 0 && (
          <div className="page-columns thirds">
            {items("list").map((r) => (
              <ListCard
                // A half-typed item must not outlive the person's session.
                key={me?.id + r.id}
                list={r}
                sharing={sharing(r)}
                editable={canEdit(r)}
                busy={busy}
                onItems={(next) =>
                  updateResource(r, { ...r.data, items: next }).then(
                    () => true,
                    () => false,
                  )
                }
              >
                {itemMenu(r)}
              </ListCard>
            ))}
          </div>
        )}
        {page === "lists" && !items("list").length && (
          <Empty
            title="Get it out of your head"
            detail="Create a private list or share one with the household."
            action={me ? () => create("list") : undefined}
          />
        )}
        {page === "packages" && items("package").length > 0 && (
          <PackagesPage
            resources={resources}
            members={state.members}
            today={householdToday()}
            busy={busy}
            canEdit={canEdit}
            sharing={sharing}
            menu={itemMenu}
            onStatus={(r, status) =>
              perform(() =>
                updateResource(r, {
                  ...r.data,
                  status,
                  statusOn: householdToday(),
                }),
              )
            }
          />
        )}
        {page === "packages" && !items("package").length && (
          <Empty
            title="Know what is on its way"
            detail="Add a package with its carrier and expected date. Keep it to yourself if it is a surprise."
            action={me ? () => create("package") : undefined}
          />
        )}
        {page === "notes" && items("note").length > 0 && (
          <div className="page-columns thirds">
            {items("note").map((r) => (
              <article className="panel module-card" key={r.id}>
                <div className="card-head">
                  <h2>
                    {emojiFor(r)} {r.data.title}
                  </h2>
                  <Pill>{sharing(r)}</Pill>
                  {itemMenu(r)}
                </div>
                {r.data.body && (
                  <p className="note-text preserve">{r.data.body}</p>
                )}
                <p className="routine-note">
                  {member(r.owner_id)?.name} ·{" "}
                  {new Date(r.updated_at).toLocaleDateString([], {
                    day: "numeric",
                    month: "short",
                  })}
                </p>
              </article>
            ))}
          </div>
        )}
        {page === "notes" && !items("note").length && (
          <Empty
            title="A place for the little things"
            detail="Keep thoughts private or share a note with everyone."
            action={me ? () => create("note") : undefined}
          />
        )}
        {page === "rewards" && (
          <Rewards
            key={filter}
            state={state}
            rewards={items("reward")}
            filter={filter}
            busy={busy}
            offline={offline}
            menu={itemMenu}
            onRedeem={async (r, memberId) => {
              if (
                await ask({
                  title: `Redeem “${r.data.title}” for ${member(memberId)?.name}?`,
                  body: `This uses ${r.data.cost} ★.`,
                  action: "Redeem",
                })
              )
                perform(() =>
                  mutate("/resources/" + r.id + "/redeem", "POST", {
                    memberId,
                  }),
                );
            }}
            onFulfil={(id) =>
              perform(() => mutate("/redemptions/" + id, "PATCH", {}))
            }
            onStars={() => void refresh().catch((e) => setError(e.message))}
          />
        )}
        {page === "habits" && (
          <HabitsPage
            // One person's habits must not outlive their session.
            key={me?.id}
            state={state}
            offline={offline}
            today={householdToday()}
            notify={notify}
          />
        )}
        {page === "vault" &&
          (me && !offline ? (
            <Vault key={me.id} ownerName={me.name} />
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
            onPreview={setPreviewTheme}
            signOutLabel={signOutLabel}
            onSignOut={() => void logout()}
          />
        )}
        {page === "people" && (
          <Household state={state} refresh={refresh} notify={notify} />
        )}
        <PhoneDock
          pages={[
            "today",
            ...MODULES.filter((m) => enabled.includes(m)),
            "people",
            ...(me ? ["preferences"] : []),
          ]}
          current={page}
          labels={labels}
          icons={icons}
          onOpen={(m) => {
            setPage(m);
            setSearch("");
            setError("");
          }}
          signOutLabel={signOutLabel}
          onSignOut={me ? () => void logout() : undefined}
        />
        <footer>
          <span>HOME / COMMAND CENTER</span>
          <span>Made for the everyday.</span>
        </footer>
      </main>
      {editor && (
        <Editor
          kind={editor.kind}
          item={editor.item}
          preset={editor.preset}
          members={state.members}
          ownerId={me!.id}
          onClose={() => {
            setEditor(null);
            setError("");
          }}
          onSave={saveResource}
        />
      )}
      <ConfirmDialog />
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
              <h2 id="unlock-title">
                {boardChore
                  ? `Finish “${boardChore.data.title}”`
                  : "Your personal space"}
              </h2>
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
                void unlockProfile();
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
                {boardChore ? "Finish chore" : "Unlock profile"}
              </button>
              {boardChore && (
                <p className="fine">The screen stays on the board.</p>
              )}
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
if (!demoActive() && "serviceWorker" in navigator && window.isSecureContext)
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
