import type { Bootstrap, Resource } from "../types";
import { reaches, type Needed, type Result } from "../schoolResults.ts";
import { addDays } from "../../server/habit-rules.mjs";
import { habitRequest, type DemoHabit } from "./habits.ts";

const KEY = "hcc-demo-v5";
// Visits saved by earlier demos. v4 kept a signed-out visit as soon as it opened.
const OLD_KEYS = ["hcc-demo-v4", "hcc-demo-v3", "hcc-demo-v2", "hcc-demo-v1"];
const habitId = "a0000000-0000-4000-8000-000000000010";
const goalId = "a0000000-0000-4000-8000-000000000011";
const members: Bootstrap["members"] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Jane",
    role: "admin",
    color: "#b95f49",
    has_pin: true,
    avatar_source: "emoji",
    avatar_version: "🦊",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "John",
    role: "adult",
    color: "#547e9c",
    has_pin: true,
    avatar_source: "emoji",
    avatar_version: "🐼",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Jimmy",
    role: "child",
    color: "#8273aa",
    has_pin: true,
    avatar_source: "emoji",
    avatar_version: "🐯",
  },
];
/** Today in the household's time zone, as the app itself counts it. */
const todayIn = (timeZone = "UTC") =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
type DemoResult = Result & { counts: "once" | "every" };
type GoalData = Resource["data"] & {
  needed: Needed;
  counts: "once" | "every";
};
type DemoState = Bootstrap & {
  demoHabits: DemoHabit[];
  demoResults: DemoResult[];
  demoVaults: Record<string, { envelope: unknown; version: number }>;
  demoInvites: Record<string, { role: "adult" | "child"; modules: string[] }>;
  demoDisabled: Bootstrap["members"];
  demoCalendarPrefs: Record<
    string,
    { visibility: "private" | "household" | "busy"; householdWrites: boolean }
  >;
};
function initial(): DemoState {
  const owner = members[0].id,
    // The visitor's own time zone, so the clock and event times look right.
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    today = todayIn(timezone),
    day = (count: number) => addDays(today, count),
    at = (time: string) => new Date(`${today}T${time}:00`).toISOString();
  const sample = (
    id: string,
    kind: string,
    title: string,
    data: Partial<Resource["data"]>,
  ): Resource => ({
    id,
    kind,
    owner_id: owner,
    visibility: "household",
    shares: {},
    version: 1,
    updated_at: new Date().toISOString(),
    data: { title, ...data },
  });
  return {
    household: {
      name: "Sample household",
      settings: {
        modules: [
          "calendar",
          "routines",
          "chores",
          "habits",
          "meals",
          "lists",
          "packages",
          "rewards",
          "notes",
          "vault",
        ],
        theme: "earthy",
        timezone,
      },
    },
    members: members.map((member) => ({ ...member })),
    resources: [
      sample("a0000000-0000-4000-8000-000000000001", "event", "Park picnic", {
        date: today,
        allDay: true,
        participants: members.map((m) => m.id),
      }),
      sample("a0000000-0000-4000-8000-000000000013", "event", "Library visit", {
        date: day(1),
        allDay: true,
        participants: [members[0].id, members[2].id],
      }),
      sample("a0000000-0000-4000-8000-000000000014", "event", "Game night", {
        date: today,
        start: at("18:00"),
        end: at("19:30"),
        participants: members.map((m) => m.id),
      }),
      sample(
        "a0000000-0000-4000-8000-000000000002",
        "chore",
        "Water the plants",
        { assignee: members[2].id, stars: 2, repeat: "daily" },
      ),
      sample("a0000000-0000-4000-8000-000000000015", "chore", "Feed the cat", {
        assignee: members[0].id,
        stars: 1,
        repeat: "daily",
      }),
      sample(
        "a0000000-0000-4000-8000-000000000016",
        "chore",
        "Sort recycling",
        {
          assignee: members[1].id,
          stars: 2,
          repeat: "weekly",
        },
      ),
      sample("a0000000-0000-4000-8000-000000000003", "list", "Groceries", {
        items: [
          { id: "milk", text: "Oat milk", done: false },
          { id: "bread", text: "Bread", done: false },
        ],
      }),
      sample("a0000000-0000-4000-8000-000000000004", "meal", "Pasta night", {
        date: today,
        slot: "dinner",
      }),
      sample(
        "a0000000-0000-4000-8000-000000000017",
        "meal",
        "Oatmeal and fruit",
        {
          date: today,
          slot: "breakfast",
        },
      ),
      sample("a0000000-0000-4000-8000-000000000018", "meal", "Taco bowls", {
        date: day(1),
        slot: "dinner",
      }),
      sample("a0000000-0000-4000-8000-000000000005", "note", "Weekend idea", {
        body: "Try the botanical garden.",
      }),
      sample(
        "a0000000-0000-4000-8000-000000000006",
        "package",
        "New sketchbook",
        { carrier: "Sample delivery", status: "shipped", expected: today },
      ),
      sample(
        "a0000000-0000-4000-8000-000000000008",
        "routine",
        "Morning tidy",
        {
          assignee: members[0].id,
          repeat: "daily",
          steps: ["Make the bed", "Open the curtains"],
          stars: 1,
        },
      ),
      sample(
        "a0000000-0000-4000-8000-000000000009",
        "reward",
        "Choose movie night",
        {
          cost: 3,
        },
      ),
      sample(goalId, "goal", "Reading milestone", {
        assignee: members[2].id,
        stars: 3,
        needed: { type: "percent", value: 80 },
        counts: "once",
      } as Partial<GoalData>),
    ],
    completions: [
      ...[-1, -2].map((count) => ({
        resource_id: "a0000000-0000-4000-8000-000000000002",
        member_id: members[2].id,
        period: day(count),
        stars: 2,
        created_at: new Date(Date.now() + count * 86400000).toISOString(),
        kind: "chore",
        title: "Water the plants",
        repeat: "daily",
      })),
      {
        resource_id: goalId,
        member_id: members[2].id,
        period: "achieved",
        stars: 3,
        created_at: new Date().toISOString(),
        kind: "goal",
        title: "Reading milestone",
      },
    ],
    progress: [],
    balances: [],
    redemptions: [],
    me: null,
    display: false,
    displayMode: "hub",
    sessionKind: "personal",
    sensitiveAccess: true,
    integrations: { google: false, microsoft: false, caldav: false },
    connectedCalendars: [
      {
        id: "a0000000-0000-4000-8000-000000000007",
        member_id: owner,
        provider: "google",
        name: "Sample calendar (simulated)",
        writable: false,
      },
    ],
    demoHabits: [
      {
        id: habitId,
        owner_id: owner,
        suggested_by: null,
        title: "Read for ten minutes",
        emoji: "📖",
        status: "active",
        shared: true,
        version: 1,
        startedOn: day(-4),
        schedules: [{ from: day(-4), schedule: { type: "daily" } }],
        pauses: [],
        records: {
          [day(-4)]: "done",
          [day(-3)]: "done",
          [day(-2)]: "skipped",
          [day(-1)]: "done",
        },
      },
      {
        id: "a0000000-0000-4000-8000-000000000019",
        owner_id: members[1].id,
        suggested_by: null,
        title: "Evening walk",
        emoji: "🚶",
        status: "active",
        shared: true,
        version: 1,
        startedOn: day(-2),
        schedules: [{ from: day(-2), schedule: { type: "daily" } }],
        pauses: [],
        records: { [day(-2)]: "done", [day(-1)]: "done" },
      },
    ],
    demoResults: [
      {
        id: "a0000000-0000-4000-8000-000000000012",
        goal_id: goalId,
        goal_title: "Reading milestone",
        member_id: members[2].id,
        added_by: owner,
        mark: { type: "percent", value: 100 },
        corrected_mark: null,
        needed: { type: "percent", value: 80 },
        stars: 3,
        counts: "once",
        tested_on: today,
        note: "Finished the sample reading challenge.",
        review_note: "",
        status: "approved",
        has_photo: false,
        reviewed_by: owner,
        version: 1,
      },
    ],
    demoVaults: {},
    demoInvites: {},
    demoDisabled: [],
    demoCalendarPrefs: {},
  };
}
function read(): DemoState {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return JSON.parse(saved) as DemoState;
  } catch {
    /* private browsing */
  }
  return initial();
}
function save(value: DemoState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    /* session only */
  }
}
/** On a first visit or after a reset, opens the sample household as Jane.
 *  A saved visit is left as it was, so signing out and wall screens still work. */
export async function openSample() {
  try {
    for (const key of OLD_KEYS) localStorage.removeItem(key);
    if (localStorage.getItem(KEY)) return;
  } catch {
    return; // Without storage there is no signed-in visit to keep.
  }
  await demoRequest("/login", "POST", { email: "jane@example.test" });
}
export function resetDemo() {
  localStorage.removeItem(KEY);
  for (const key of OLD_KEYS) localStorage.removeItem(key);
  location.reload();
}
const unavailable = (): never => {
  throw new Error("Not available in the demo");
};
function period(resource: Resource, date: string) {
  if (resource.data.repeat === "once") return "once";
  if (resource.data.repeat !== "weekly") return date;
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}
function award(
  state: DemoState,
  resource: Resource,
  memberId: string,
  date: string,
) {
  const p = period(resource, date);
  if (
    state.completions.some(
      (c) =>
        c.resource_id === resource.id &&
        c.member_id === memberId &&
        c.period === p,
    )
  )
    return;
  state.completions.push({
    resource_id: resource.id,
    member_id: memberId,
    period: p,
    local_date: date,
    stars: resource.data.stars || 0,
    created_at: new Date().toISOString(),
    kind: resource.kind,
    title: resource.data.title,
    repeat: resource.data.repeat,
  });
}
/** Stars earned minus stars spent, so a balance always matches its history. */
function starsOf(state: DemoState, memberId: string) {
  const sum = (values: number[]) => values.reduce((a, b) => a + Number(b), 0),
    mine = (x: { member_id: string }) => x.member_id === memberId;
  return (
    sum(state.completions.filter(mine).map((c) => c.stars)) -
    sum(state.redemptions.filter(mine).map((r) => r.cost))
  );
}
const EARNED = "This child already has the stars for this goal.";
const goalData = (resource: Resource) => resource.data as GoalData;
const earned = (state: DemoState, goalId: string, memberId: string) =>
  state.completions.some(
    (c) => c.resource_id === goalId && c.member_id === memberId,
  );
export async function demoRequest<T>(
  path: string,
  method: string,
  body: unknown,
): Promise<T> {
  const state = read(),
    today = () => todayIn(state.household.settings.timezone);
  const data = (body || {}) as Record<string, any>;
  let result: unknown = { ok: true };
  if (path === "/status" && method === "GET")
    result = {
      setupRequired: false,
      googleConfigured: false,
      theme: state.household.settings.theme,
    };
  else if (path === "/bootstrap" && method === "GET") {
    state.balances = state.members.map((m) => ({
      id: m.id,
      balance: String(starsOf(state, m.id)),
    }));
    result = state;
  } else if (path === "/login" && method === "POST") {
    const member =
      state.members.find(
        (m) =>
          m.name.toLowerCase() ===
          String(data.email || "")
            .split("@")[0]
            .toLowerCase(),
      ) || state.members[0];
    state.me = member;
    state.display = false;
    state.displayMode = "hub";
    state.sessionKind = "personal";
    state.pinSession = false;
    state.sensitiveAccess = true;
  } else if (path === "/children" && method === "GET") {
    result = {
      children:
        (state.household.settings.childSignIn ?? true)
          ? state.members.filter(
              (m) => m.role === "child" && m.has_pin && !m.email,
            )
          : [],
    };
  } else if (path === "/children/sign-in" && method === "POST") {
    const child = state.members.find(
      (m) =>
        m.id === data.memberId && m.role === "child" && m.has_pin && !m.email,
    );
    if (!child) return unavailable();
    state.me = child;
    state.display = false;
    state.displayMode = "hub";
    state.sessionKind = "personal";
    state.pinSession = false;
    state.sensitiveAccess = false;
  } else if (path === "/logout" && method === "POST") {
    state.me = null;
    state.display = false;
    state.displayMode = "hub";
  } else if (path === "/display/mode" && method === "POST") {
    const actor = state.members.find(
      (m) => m.id === data.memberId && m.role !== "child",
    );
    if (!actor || !["hub", "board", "calendar"].includes(data.mode))
      throw new Error("Not available in the demo");
    state.displayMode = data.mode;
    state.deviceTheme = data.theme || null;
    state.display = data.mode !== "hub";
    state.me = state.display ? null : actor;
    state.sessionKind = state.display
      ? "display"
      : data.pin
        ? "pin"
        : "personal";
    state.pinSession = !state.display && !!data.pin;
    state.sensitiveAccess = !state.display && !data.pin;
  } else if (/^\/display\/lists\/[^/]+$/.test(path) && method === "POST") {
    const list = state.resources.find(
      (r) => r.id === path.split("/")[3] && r.kind === "list",
    );
    if (!list?.data.items) throw new Error("Not available in the demo");
    const item = list.data.items.find((i) => i.id === data.itemId);
    if (!item) throw new Error("Not available in the demo");
    item.done = !!data.done;
    list.version++;
  } else if (path === "/display" && method === "POST") {
    state.me = null;
    state.display = true;
    if (state.displayMode === "hub") state.displayMode = "board";
    state.sessionKind = "display";
    state.pinSession = false;
    state.sensitiveAccess = false;
  } else if (path === "/unlock" && method === "POST") {
    const member = state.members.find(
      (m) => m.id === data.memberId && m.has_pin,
    );
    if (!state.display || !member) throw new Error("Not available in the demo");
    state.me = member;
    state.display = false;
    state.pinSession = true;
    state.sessionKind = "pin";
    state.sensitiveAccess = false;
  } else if (path === "/reauth" && method === "POST")
    state.sensitiveAccess = true;
  else if (path === "/preferences" && method === "PATCH") {
    const member = state.members.find((m) => m.id === state.me?.id);
    if (member) member.preferences = { ...member.preferences, ...data };
  } else if (path === "/household" && method === "PATCH") {
    const { name, ...settings } = data;
    state.household.name = name || state.household.name;
    Object.assign(state.household.settings, settings);
  } else if (path === "/invitations" && method === "POST") {
    const token = crypto.randomUUID();
    state.demoInvites[token] = {
      role: data.role === "child" ? "child" : "adult",
      modules: Array.isArray(data.modules)
        ? data.modules
        : [...state.household.settings.modules],
    };
    result = { token, role: state.demoInvites[token].role };
  } else if (path === "/join" && method === "POST") {
    const invite = state.demoInvites[String(data.token)];
    if (!invite) unavailable();
    const member = {
      id: crypto.randomUUID(),
      name: String(data.name || "Sample guest"),
      email: String(data.email || "guest@example.test"),
      role: invite.role,
      color: "#6d8c77",
      avatar_source: "emoji",
      avatar_version: "🦉",
      has_pin: true,
    };
    state.members.push(member);
    state.me = member;
    state.display = false;
    state.displayMode = "hub";
    state.sessionKind = "personal";
    state.sensitiveAccess = true;
    delete state.demoInvites[String(data.token)];
  } else if (path === "/members" && method === "POST") {
    const member = {
      id: crypto.randomUUID(),
      name: String(data.name || "Sample child"),
      role: "child" as const,
      color: String(data.color || "#e99866"),
      ...(data.signIn === "password" && { email: String(data.email) }),
      has_pin: data.signIn !== "password",
      avatar_source: "emoji",
      avatar_version: "🐥",
    };
    state.members.push(member);
    result = { id: member.id };
  } else if (path === "/admin/members" && method === "GET") {
    result = {
      members: [
        ...state.members.map((m) => ({
          ...m,
          disabled_at: null,
          has_password: m.role !== "child" || !!m.email,
        })),
        ...state.demoDisabled.map((m) => ({
          ...m,
          disabled_at: new Date().toISOString(),
        })),
      ],
    };
  } else if (path.startsWith("/members/")) {
    if (
      !/^\/members\/[^/]+(?:\/(?:restore|avatar|revoke-sessions|reset-link|sign-in))?$/.test(
        path,
      )
    )
      unavailable();
    const [, , id, action] = path.split("/");
    const member = state.members.find((m) => m.id === id);
    if (action === "restore" && method === "POST") {
      const removed = state.demoDisabled.find((m) => m.id === id);
      if (!removed) throw new Error("Not available in the demo");
      state.members.push(removed);
      state.demoDisabled = state.demoDisabled.filter((m) => m.id !== id);
    } else if (!member) throw new Error("Not available in the demo");
    else if (!action && method === "PATCH") {
      if (data.modules !== undefined) member.allowed_modules = data.modules;
      if (data.role !== undefined) {
        if (!["admin", "adult", "child"].includes(data.role)) unavailable();
        member.role = data.role;
      }
    } else if (!action && method === "DELETE") {
      if (member.id === state.me?.id) unavailable();
      state.demoDisabled.push(member);
      state.members = state.members.filter((m) => m.id !== id);
    } else if (action === "sign-in" && method === "PUT") {
      if (data.way === "pin") {
        member.has_pin = true;
        delete member.email;
      } else member.email = String(data.email);
    } else if (action === "avatar" && method === "PUT") {
      member.avatar_source = data.source;
      member.avatar_version = data.emoji || "🙂";
    } else if (action === "revoke-sessions" && method === "POST") {
      // No other browser sessions exist in the demo.
    } else if (action === "reset-link" && method === "DELETE") {
      // Sample links are local to this demo.
    } else unavailable();
  } else if (path === "/pin" && method === "POST") {
    const member = state.members.find(
      (m) => m.id === (data.memberId || state.me?.id),
    );
    if (!member) throw new Error("Not available in the demo");
    member.has_pin = true;
  } else if (path === "/password" && method === "POST") {
    if (!state.me) unavailable();
  } else if (path === "/resources" && method === "POST") {
    const id = data.id || crypto.randomUUID();
    state.resources.push({
      id,
      kind: data.kind,
      owner_id: state.me?.id || members[0].id,
      visibility: data.visibility || "household",
      shares: data.shares || {},
      data: data.data,
      version: 1,
      updated_at: new Date().toISOString(),
    });
    result = { id };
  } else if (path.startsWith("/resources/")) {
    if (!/^\/resources\/[^/]+(?:\/(?:complete|progress|redeem))?$/.test(path))
      unavailable();
    const [, , id, action] = path.split("/");
    const resource = state.resources.find((r) => r.id === id);
    if (!resource) unavailable();
    if (resource && action === "complete" && method === "POST") {
      const memberId = data.memberId || state.me?.id || state.members[0].id;
      const date = data.date || today();
      if (resource.kind === "routine") {
        const steps =
          state.progress?.find(
            (p) =>
              p.resource_id === id &&
              p.member_id === memberId &&
              p.period === period(resource, date),
          )?.steps || [];
        if (!resource.data.steps?.every((_, index) => steps.includes(index)))
          throw new Error("Finish each routine step first.");
      }
      award(state, resource, memberId, date);
    } else if (resource && action === "redeem" && method === "POST") {
      const memberId = data.memberId || state.me?.id;
      const cost = resource.data.cost || 0;
      if (!memberId || starsOf(state, memberId) < cost)
        throw new Error("Earn more stars before redeeming.");
      state.redemptions.push({
        id: crypto.randomUUID(),
        member_id: memberId,
        title: resource.data.title,
        cost,
        fulfilled: false,
        created_at: new Date().toISOString(),
      });
    } else if (resource && action === "progress" && method === "POST") {
      if (
        resource.kind !== "routine" ||
        !Number.isInteger(data.index) ||
        data.index < 0 ||
        data.index >= (resource.data.steps?.length || 0) ||
        typeof data.done !== "boolean"
      )
        unavailable();
      const memberId = data.memberId || state.me?.id || state.members[0].id;
      const date = data.date || today();
      const p = period(resource, date);
      state.progress ||= [];
      let progress = state.progress.find(
        (x) =>
          x.resource_id === id && x.member_id === memberId && x.period === p,
      );
      if (!progress) {
        progress = {
          resource_id: id,
          member_id: memberId,
          period: p,
          steps: [],
        };
        state.progress.push(progress);
      }
      progress.steps = data.done
        ? [...new Set([...progress.steps, data.index])].sort((a, b) => a - b)
        : progress.steps.filter((index) => index !== data.index);
      const finished = !!resource.data.steps?.every((_, index) =>
        progress!.steps.includes(index),
      );
      if (finished) award(state, resource, memberId, date);
      result = { ok: true, completed: finished };
    } else if (resource && !action && method === "DELETE")
      state.resources = state.resources.filter((r) => r.id !== id);
    else if (resource && !action && method === "PATCH") {
      Object.assign(resource, {
        data: data.data,
        visibility: data.visibility ?? resource.visibility,
        shares: data.shares ?? resource.shares,
        version: resource.version + 1,
      });
      result = { version: resource.version };
    } else unavailable();
  } else if (/^\/redemptions\/[^/]+$/.test(path) && method === "PATCH") {
    const redemption = state.redemptions.find(
      (r) => r.id === path.split("/")[2],
    );
    if (!redemption) throw new Error("Not available in the demo");
    redemption.fulfilled = true;
  } else if (path.startsWith("/stars?") && method === "GET")
    result = { stars: [], next: null };
  else if (path === "/weather" && method === "GET")
    result = { configured: false };
  else if (path === "/weather/location" && method === "PUT") {
    state.household.settings.weather = data.query
      ? {
          label: String(data.query),
          unit: data.unit || "celsius",
          places: data.places || [],
        }
      : undefined;
  } else if (path === "/export" && method === "GET") {
    result = {
      format: 1,
      exportedAt: new Date().toISOString(),
      household: state.household,
      members: state.members,
      resources: state.resources,
      completions: state.completions,
      redemptions: state.redemptions,
    };
  } else if (path === "/vault" && method === "GET") {
    result = state.demoVaults[state.me?.id || ""] || null;
  } else if (path === "/vault" && method === "PUT") {
    const id = state.me?.id;
    if (!id || !data.envelope) throw new Error("Not available in the demo");
    const version = (state.demoVaults[id]?.version || 0) + 1;
    state.demoVaults[id] = { envelope: data.envelope, version };
    result = { version };
  } else if (/^\/habits(?:[/?]|$)/.test(path)) {
    const me = state.members.find((m) => m.id === state.me?.id);
    if (!me) return unavailable();
    result = habitRequest(
      state.demoHabits,
      me,
      state.members,
      today(),
      path,
      method,
      data,
    );
    if (result === undefined) unavailable();
  } else if (path === "/achievements" && method === "POST") {
    const goal = state.resources.find((r) => r.id === data.goalId);
    if (!goal) return unavailable();
    const { needed, counts, stars = 0, title } = goalData(goal);
    if (counts === "once" && earned(state, goal.id, data.memberId))
      throw new Error(EARNED);
    state.demoResults.unshift({
      id: data.id || crypto.randomUUID(),
      goal_id: goal.id,
      goal_title: title,
      member_id: data.memberId,
      added_by: state.me?.id || null,
      mark: data.mark,
      corrected_mark: null,
      needed,
      stars,
      counts,
      tested_on: data.testedOn || today(),
      note: data.note || "",
      review_note: "",
      status: "waiting",
      has_photo: false,
      reviewed_by: null,
      version: 1,
    });
  } else if (path.startsWith("/achievements/") && method === "POST") {
    const [, , id, action] = path.split("/");
    const found = state.demoResults.find((r) => r.id === id);
    if (!found || !["review", "withdraw"].includes(action))
      return unavailable();
    if (
      found.status !== "waiting" &&
      !(action === "withdraw" && found.status === "returned")
    )
      throw new Error("This result was already answered.");
    if (action === "withdraw") found.status = "withdrawn";
    else {
      const approve = data.action === "approve",
        mark = (approve && data.mark) || found.mark;
      if (approve) {
        if (reaches(mark, found.needed) === false)
          throw new Error("This mark is below the goal.");
        if (
          found.counts === "once" &&
          earned(state, found.goal_id, found.member_id)
        )
          throw new Error(EARNED);
        state.completions.push({
          resource_id: found.goal_id,
          member_id: found.member_id,
          period: found.counts === "once" ? "achieved" : found.id,
          stars: found.stars,
          created_at: new Date().toISOString(),
          kind: "goal",
          title: found.goal_title,
        });
        if (JSON.stringify(mark) !== JSON.stringify(found.mark))
          found.corrected_mark = mark;
      }
      found.status = approve ? "approved" : "returned";
      found.reviewed_by = state.me?.id || null;
      found.review_note = data.note || "";
    }
    found.version++;
  } else if (/^\/achievements\/[^/]+$/.test(path) && method === "PATCH") {
    const result = state.demoResults.find((r) => r.id === path.split("/")[2]);
    if (!result) throw new Error("Not available in the demo");
    result.mark = data.mark || result.mark;
    result.note = data.note ?? result.note;
    result.tested_on = data.testedOn || result.tested_on;
    result.status = "waiting";
    result.review_note = "";
    result.version++;
  } else if (
    /^\/achievements\/[^/]+\/photo$/.test(path) &&
    method === "DELETE"
  ) {
    const result = state.demoResults.find((r) => r.id === path.split("/")[2]);
    if (!result) throw new Error("Not available in the demo");
    result.has_photo = false;
  } else if (/^\/achievements(?:\?.*)?$/.test(path) && method === "GET")
    result = {
      goals: state.resources
        .filter((r) => r.kind === "goal")
        .map((r) => ({
          id: r.id,
          version: r.version,
          data: r.data,
          earned_by:
            goalData(r).counts === "once"
              ? state.members
                  .filter((m) => earned(state, r.id, m.id))
                  .map((m) => m.id)
              : [],
        })),
      results: state.demoResults,
      next: null,
    };
  else if (path === "/recovery" && method === "GET")
    result = { code: null, links: [] };
  else if (path.startsWith("/recovery/") || path === "/recovery/code")
    unavailable();
  else if (path === "/admin/backups" && method === "GET")
    result = {
      settings: { frequency: "off", hour: 2, weekday: 1, keep: 7 },
      available: false,
      reason: "Sample demo",
      running: false,
      problem: null,
      lastSuccess: null,
      lastError: null,
      files: [],
    };
  else if (path.startsWith("/admin/backups")) unavailable();
  else if (path.startsWith("/setup/check?") && method === "GET")
    result = { checks: [] };
  else if (path.startsWith("/setup")) unavailable();
  else if (path === "/calendars/refresh" && method === "POST")
    result = { errors: [] };
  else if (path === "/calendars" && method === "GET")
    result = {
      providers: { google: false, microsoft: false, caldav: false },
      calendars: (state.connectedCalendars || []).map((calendar) => ({
        ...calendar,
        visibility:
          state.demoCalendarPrefs[calendar.id]?.visibility || "household",
        household_writes:
          state.demoCalendarPrefs[calendar.id]?.householdWrites || false,
        synced_at: null,
        error: null,
      })),
    };
  else if (/^\/calendars\/[^/]+$/.test(path) && method === "PATCH") {
    const id = path.split("/")[2];
    if (!state.connectedCalendars?.some((c) => c.id === id)) unavailable();
    state.demoCalendarPrefs[id] = {
      visibility: data.visibility || "household",
      householdWrites: !!data.householdWrites,
    };
  } else if (
    /^\/calendars\/(google|microsoft|caldav)\/disconnect$/.test(path) &&
    method === "POST"
  ) {
    const provider = path.split("/")[2];
    state.connectedCalendars = state.connectedCalendars?.filter(
      (c) => c.provider !== provider,
    );
  } else if (path.startsWith("/calendars/") || path.startsWith("/oauth/"))
    unavailable();
  else if (path === "/sessions" && method === "GET") result = { sessions: [] };
  else if (path.startsWith("/sessions/") && method === "DELETE") unavailable();
  else if (path === "/providers" && method === "GET")
    result = { google: false, microsoft: false, caldav: false };
  else if (path === "/events/people") unavailable();
  else unavailable();
  // "me" is a copy of a member, so it follows every change to that member.
  if (state.me)
    state.me = state.members.find((m) => m.id === state.me!.id) || state.me;
  save(state);
  return result as T;
}
