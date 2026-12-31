import test from "node:test";
import assert from "node:assert/strict";
import { installDemoAdapter, request } from "../api.ts";
import { demoRequest, openSample, resetDemo } from "./index.ts";

function storage() {
  const values = new Map([
    ["hcc-shared-cache-v2", "unsynced-real-cache"],
    ["hcc-shared-pending-v2:real", "unsynced-real-edit"],
    ["hcc-offline-owner-v2", "real-owner"],
    ["hcc-sidebar", "compact"],
  ]);
  const touched = [];
  globalThis.localStorage = {
    get length() {
      return values.size;
    },
    key(index) {
      return [...values.keys()][index] ?? null;
    },
    getItem(key) {
      touched.push(["get", key]);
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      touched.push(["set", key]);
      values.set(key, value);
    },
    removeItem(key) {
      touched.push(["remove", key]);
      values.delete(key);
    },
  };
  return { values, touched };
}

test("demo sign-in, edit, completion and reset leave real offline data alone", async () => {
  const { values, touched } = storage();
  let reloaded = false;
  globalThis.location = {
    reload() {
      reloaded = true;
    },
  };
  globalThis.crypto ??= (await import("node:crypto")).webcrypto;
  installDemoAdapter(demoRequest);

  await assert.rejects(request("/bootstrap"), { status: 401 });
  await request("/login", "POST", {
    email: "jane@example.test",
    password: "sample",
  });
  let state = await request("/bootstrap");
  assert.equal(state.me.name, "Jane");
  const id = state.resources.find((r) => r.kind === "chore").id;
  await request(`/resources/${id}`, "PATCH", {
    data: { title: "Sample edit", stars: 2 },
  });
  await request(`/resources/${id}/complete`, "POST", { memberId: state.me.id });
  const routine = state.resources.find((r) => r.kind === "routine");
  await request(`/resources/${routine.id}/progress`, "POST", {
    memberId: state.me.id,
    date: localToday(),
    index: 0,
    done: true,
  });
  await request(`/resources/${routine.id}/progress`, "POST", {
    memberId: state.me.id,
    date: localToday(),
    index: 1,
    done: true,
  });
  await request(`/habits/${state.demoHabits[0].id}/check`, "PUT", {
    day: localToday(),
    state: "done",
  });
  state = await request("/bootstrap");
  assert.equal(
    state.resources.find((r) => r.id === id).data.title,
    "Sample edit",
  );
  assert.equal(state.completions.length, 5);
  assert.equal(state.balances.find((b) => b.id === state.me.id).balance, "3");
  assert.equal(
    (await request("/habits?view=week")).mine[0].recent[0].state,
    "done",
  );
  assert.equal((await request("/stars?before=sample")).stars.length, 0);
  assert.equal((await request("/achievements")).goals.length, 1);
  assert.equal((await request("/achievements")).results.length, 1);
  assert.equal((await request("/admin/backups")).files.length, 0);
  assert.equal((await request("/recovery")).links.length, 0);
  resetDemo();
  assert.equal(reloaded, true);
  assert.equal(values.has("hcc-demo-v5"), false);
  assert.equal(values.get("hcc-shared-cache-v2"), "unsynced-real-cache");
  assert.equal(values.get("hcc-shared-pending-v2:real"), "unsynced-real-edit");
  assert.equal(values.get("hcc-sidebar"), "compact");
  assert.deepEqual(
    touched.filter(([, key]) => !key.startsWith("hcc-demo-")),
    [],
  );
});

const localToday = () => new Intl.DateTimeFormat("en-CA").format(new Date());
const signInAs = (name) =>
  request("/login", "POST", {
    email: name + "@example.test",
    password: "sample",
  });

async function signedIn() {
  const saved = storage();
  globalThis.location = { reload() {} };
  globalThis.crypto ??= (await import("node:crypto")).webcrypto;
  installDemoAdapter(demoRequest);
  await request("/login", "POST", {
    email: "jane@example.test",
    password: "sample",
  });
  return saved;
}

test("Family Board, Calendar Display, PIN unlock and relock", async () => {
  await signedIn();
  const jane = (await request("/bootstrap")).me.id;
  await request("/display/mode", "POST", {
    mode: "board",
    memberId: jane,
    pin: "123456",
  });
  let state = await request("/bootstrap");
  assert.equal(state.display, true);
  assert.equal(state.displayMode, "board");
  assert.equal(state.me, null);
  const list = state.resources.find((r) => r.kind === "list");
  await request(`/display/lists/${list.id}`, "POST", {
    itemId: list.data.items[0].id,
    done: true,
    version: list.version,
  });
  assert.equal(
    (await request("/bootstrap")).resources.find((r) => r.id === list.id).data
      .items[0].done,
    true,
  );
  await request("/unlock", "POST", { memberId: jane, pin: "123456" });
  state = await request("/bootstrap");
  assert.equal(state.pinSession, true);
  assert.equal(state.me.id, jane);
  await request("/display", "POST", {});
  assert.equal((await request("/bootstrap")).display, true);
  await request("/display/mode", "POST", {
    mode: "calendar",
    memberId: jane,
    pin: "123456",
  });
  state = await request("/bootstrap");
  assert.equal(state.displayMode, "calendar");
  assert.equal(state.display, true);
  await request("/display/mode", "POST", {
    mode: "hub",
    memberId: jane,
    pin: "123456",
  });
  state = await request("/bootstrap");
  assert.equal(state.displayMode, "hub");
  assert.equal(state.display, false);
});

test("routine steps complete once and award its stars", async () => {
  await signedIn();
  let state = await request("/bootstrap");
  const routine = state.resources.find((r) => r.kind === "routine");
  const memberId = state.me.id;
  const date = localToday();
  await assert.rejects(
    request(`/resources/${routine.id}/complete`, "POST", { memberId, date }),
    /Finish each routine step first/,
  );
  let step = await request(`/resources/${routine.id}/progress`, "POST", {
    memberId,
    date,
    index: 0,
    done: true,
  });
  assert.equal(step.completed, false);
  state = await request("/bootstrap");
  assert.deepEqual(state.progress[0].steps, [0]);
  step = await request(`/resources/${routine.id}/progress`, "POST", {
    memberId,
    date,
    index: 1,
    done: true,
  });
  assert.equal(step.completed, true);
  await request(`/resources/${routine.id}/progress`, "POST", {
    memberId,
    date,
    index: 1,
    done: true,
  });
  state = await request("/bootstrap");
  assert.equal(
    state.completions.filter((c) => c.resource_id === routine.id).length,
    1,
  );
  assert.equal(state.balances.find((b) => b.id === memberId).balance, "1");
});

test("members and reward fulfilment persist in the demo", async () => {
  await signedIn();
  const made = await request("/members", "POST", {
    name: "Jenny",
    pin: "123456",
    color: "#123456",
  });
  await request(`/members/${made.id}`, "PATCH", { role: "adult" });
  let state = await request("/bootstrap");
  assert.equal(state.members.find((m) => m.id === made.id).role, "adult");
  await request(`/members/${made.id}`, "DELETE", {});
  state = await request("/bootstrap");
  assert.equal(
    state.members.some((m) => m.id === made.id),
    false,
  );
  assert.equal(
    (await request("/admin/members")).members.find((m) => m.id === made.id)
      .disabled_at !== null,
    true,
  );
  const reward = state.resources.find((r) => r.kind === "reward");
  const jimmy = state.members.find((m) => m.name === "Jimmy");
  assert.equal(state.balances.find((b) => b.id === jimmy.id).balance, "7");
  await request(`/resources/${reward.id}/redeem`, "POST", {
    memberId: jimmy.id,
  });
  state = await request("/bootstrap");
  assert.equal(state.balances.find((b) => b.id === jimmy.id).balance, "4");
  await request(`/redemptions/${state.redemptions[0].id}`, "PATCH", {});
  assert.equal((await request("/bootstrap")).redemptions[0].fulfilled, true);
});

test("private space, calendars, invitations and unknown routes", async () => {
  await signedIn();
  assert.equal(await request("/vault"), null);
  const envelope = { sample: "encrypted test envelope" };
  assert.deepEqual(await request("/vault", "PUT", { envelope, version: 0 }), {
    version: 1,
  });
  assert.deepEqual(await request("/vault"), { envelope, version: 1 });
  assert.deepEqual(await request("/calendars/refresh", "POST", {}), {
    errors: [],
  });
  const invite = await request("/invitations", "POST", {
    role: "child",
    modules: ["calendar"],
  });
  assert.equal(typeof invite.token, "string");
  assert.ok(invite.token.length > 0);
  await assert.rejects(request("/does-not-exist"), /Not available in the demo/);
  await assert.rejects(
    request("/resources/not-a-resource/complete", "POST", {}),
    /Not available in the demo/,
  );
  const state = await request("/bootstrap");
  assert.equal(
    state.balances.find(
      (b) => b.id === state.members.find((m) => m.name === "Jimmy").id,
    ).balance,
    "7",
  );
  assert.equal(
    new Set(state.members.map((m) => m.avatar_version)).size,
    state.members.length,
  );
  assert.ok(state.resources.filter((r) => r.kind === "chore").length >= 3);
  assert.ok(state.resources.filter((r) => r.kind === "meal").length >= 3);
  assert.ok(state.resources.filter((r) => r.kind === "event").length >= 3);
  const jimmy = state.members.find((m) => m.name === "Jimmy");
  assert.equal(
    state.completions
      .filter((c) => c.member_id === jimmy.id)
      .reduce((sum, c) => sum + c.stars, 0),
    7,
  );
  await assert.rejects(
    request(`/resources/${state.resources[0].id}/made-up`, "POST", {}),
    /Not available in the demo/,
  );
  await assert.rejects(
    request(
      `/calendars/${state.connectedCalendars[0].id}/made-up`,
      "PATCH",
      {},
    ),
    /Not available in the demo/,
  );
});

test("the clock and event times use the visitor's time zone", async () => {
  await signedIn();
  const state = await request("/bootstrap");
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  assert.equal(state.household.settings.timezone, timeZone);
  const { start } = state.resources.find(
    (r) => r.data.title === "Game night",
  ).data;
  assert.equal(new Date(start).getHours(), 18);
  assert.equal((await request("/habits?view=week")).today, localToday());
});

test("habits can be skipped, shared, and suggested to someone else", async () => {
  await signedIn();
  const members = (await request("/bootstrap")).members;
  const john = members.find((m) => m.name === "John");
  let board = await request("/habits?view=week");
  const [mine] = board.mine;
  const today = board.today;
  assert.deepEqual(
    board.shared.map((h) => h.title),
    ["Evening walk"],
  );
  assert.equal(mine.streak.current, 3);
  const check = (state) =>
    request(`/habits/${mine.id}/check`, "PUT", { day: today, state });
  const now = async () =>
    (await request("/habits?view=week")).mine[0].recent[0].state;
  await check("skipped");
  assert.equal(await now(), "skipped");
  await check(null);
  assert.equal(await now(), "open");
  await request("/habits", "POST", {
    title: "Drink water",
    schedule: { type: "daily" },
    memberId: john.id,
  });
  board = await request("/habits?view=week");
  assert.equal(board.mine.length, 1);
  assert.equal(board.sent[0].owner_id, john.id);
  await signInAs("john");
  board = await request("/habits?view=week");
  assert.equal(board.shared[0].title, "Read for ten minutes");
  assert.equal(board.suggestions[0].title, "Drink water");
  const suggestion = board.suggestions[0];
  await request(`/habits/${suggestion.id}/accept`, "POST", { version: 1 });
  board = await request("/habits?view=month");
  assert.equal(board.suggestions.length, 0);
  assert.equal(board.mine.length, 2);
  for (const action of ["pause", "resume", "archive", "restore"])
    await request(`/habits/${suggestion.id}/${action}`, "POST", {});
  assert.equal(await now(), "open");
});

test("school goals keep their rules and give stars once", async () => {
  await signedIn();
  const state = await request("/bootstrap");
  const jimmy = state.members.find((m) => m.name === "Jimmy").id;
  const needed = { type: "percent", value: 90 };
  const { id: goalId } = await request("/resources", "POST", {
    kind: "goal",
    data: { title: "Maths", needed, stars: 10, counts: "every" },
  });
  const goal = (await request("/achievements")).goals.find(
    (g) => g.id === goalId,
  );
  assert.deepEqual(goal.data.needed, needed);
  assert.equal(goal.data.counts, "every");
  const add = (id, value) =>
    request("/achievements", "POST", {
      id,
      goalId,
      memberId: jimmy,
      mark: { type: "percent", value },
    });
  const approve = (id) =>
    request(`/achievements/${id}/review`, "POST", { action: "approve" });
  const balance = async () =>
    (await request("/bootstrap")).balances.find((b) => b.id === jimmy).balance;
  await add("low", 85);
  await assert.rejects(approve("low"), /below the goal/);
  await add("good", 95);
  await approve("good");
  await assert.rejects(approve("good"), /already answered/);
  assert.equal(await balance(), "17");
  assert.equal(
    (await request("/bootstrap")).completions.filter(
      (c) => c.resource_id === goalId,
    ).length,
    1,
  );
  await assert.rejects(
    request("/achievements", "POST", {
      goalId: state.resources.find((r) => r.data.title === "Reading milestone")
        .id,
      memberId: jimmy,
      mark: { type: "percent", value: 100 },
    }),
    /already has the stars/,
  );
});

test("too few stars are refused and preferences survive signing out", async () => {
  await signedIn();
  const state = await request("/bootstrap");
  const reward = state.resources.find((r) => r.kind === "reward");
  await assert.rejects(
    request(`/resources/${reward.id}/redeem`, "POST", {
      memberId: state.me.id,
    }),
    /Earn more stars/,
  );
  await request("/preferences", "PATCH", { theme: "sunset-coral" });
  await request("/logout", "POST", {});
  await signInAs("jane");
  assert.equal(
    (await request("/bootstrap")).me.preferences.theme,
    "sunset-coral",
  );
});

test("a first visit opens as Jane, and signing out stays signed out", async () => {
  const { values } = storage();
  globalThis.location = { reload() {} };
  installDemoAdapter(demoRequest);
  await openSample();
  assert.equal((await request("/bootstrap")).me.name, "Jane");
  await request("/logout", "POST", {});
  await openSample();
  await assert.rejects(request("/bootstrap"), { status: 401 });
  resetDemo();
  assert.equal(values.has("hcc-demo-v5"), false);
  await openSample();
  assert.equal((await request("/bootstrap")).me.name, "Jane");
});

test("a wall screen is still a wall screen after a reload", async () => {
  await signedIn();
  await request("/display", "POST", {});
  await openSample();
  const state = await request("/bootstrap");
  assert.equal(state.display, true);
  assert.equal(state.me, null);
});

test("a signed-out visit saved by the older demo does not block the new one", async () => {
  const { values } = storage();
  values.set("hcc-demo-v4", JSON.stringify({ me: null }));
  installDemoAdapter(demoRequest);
  await openSample();
  assert.equal((await request("/bootstrap")).me.name, "Jane");
  assert.equal(values.has("hcc-demo-v4"), false);
  assert.equal(values.get("hcc-shared-cache-v2"), "unsynced-real-cache");
});
