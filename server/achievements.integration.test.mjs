import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import sharp from "sharp";
import { createApi, MODULES } from "./api.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";

const PASSWORD = "a synthetic achievements password",
  PIN = "294715",
  marks = (score, total = 20) => ({ type: "marks", score, total }),
  denied = (status) => (e) => e.status === status;

test(
  "school achievements: goals, private results, review and stars",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
      schema = "achievements_test_" + randomUUID().replaceAll("-", "");
    await root.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({
      connectionTimeoutMillis: 5000,
      options: "-c search_path=" + schema,
    });
    t.after(async () => {
      await pool.end();
      await root.query(`DROP SCHEMA ${schema} CASCADE`);
      await root.end();
    });
    await migrate(pool);
    const setupToken = await initializeSetup(pool),
      api = createApi(pool),
      person = (name) => client(api, { ip: "achievements-" + name }),
      owner = person("owner"),
      adult = person("adult"),
      jenny = person("jenny"),
      jimmy = person("jimmy"),
      board = person("board"),
      hall = person("hall");
    await owner("/setup", "POST", {
      setupToken,
      household: "Fixture",
      name: "Owner",
      email: "owner@example.test",
      password: PASSWORD,
    });
    for (const [who, name, role] of [
      [adult, "Adult", "adult"],
      [jenny, "Jenny", "child"],
      [jimmy, "Jimmy", "child"],
    ]) {
      const { token } = await owner("/invitations", "POST", { role });
      await who("/join", "POST", {
        token,
        email: name.toLowerCase() + "@example.test",
        name,
        password: PASSWORD,
      });
    }
    const idOf = async (who) => (await who("/bootstrap")).me.id,
      ownerId = await idOf(owner),
      jennyId = await idOf(jenny),
      jimmyId = await idOf(jimmy),
      kidId = (await owner("/members", "POST", { name: "Johnny", pin: PIN }))
        .id;
    for (const [device, mode] of [
      [board, "board"],
      [hall, "calendar"],
    ]) {
      await device("/login", "POST", {
        email: "owner@example.test",
        password: PASSWORD,
      });
      await device("/display/mode", "POST", {
        mode,
        memberId: ownerId,
        password: PASSWORD,
      });
      assert.equal((await device("/bootstrap")).displayMode, mode);
    }

    const goalData = (change = {}) => ({
        title: "Maths test",
        assignee: jennyId,
        needed: { type: "percent", value: 90 },
        stars: 10,
        counts: "every",
        ...change,
      }),
      addGoal = async (change, who = owner) =>
        (
          await who("/resources", "POST", {
            kind: "goal",
            data: goalData(change),
          })
        ).id,
      send = async (who, goalId, change = {}) => {
        const id = randomUUID();
        await who("/achievements", "POST", {
          id,
          goalId,
          mark: marks(18),
          testedOn: "2026-01-15",
          ...change,
        });
        return id;
      },
      find = async (who, id) =>
        (await who("/achievements")).results.find((r) => r.id === id),
      review = (who, id, body) =>
        who(`/achievements/${id}/review`, "POST", { version: 1, ...body }),
      balance = async (id) =>
        Number(
          (await owner("/bootstrap")).balances.find((b) => b.id === id).balance,
        ),
      photo = (
        await sharp({
          create: { width: 60, height: 20, channels: 3, background: "#c0ffee" },
        })
          .jpeg()
          .toBuffer()
      ).toString("base64");

    const maths = await addGoal(),
      jimmyGoal = await addGoal({ title: "Spelling", assignee: jimmyId }),
      shared = await addGoal({
        title: "Reading level",
        assignee: undefined,
        needed: { type: "grade", text: "Level 4 or higher" },
        stars: 25,
        counts: "once",
      });

    await t.test("only adults make goals, and only for children", async () => {
      await assert.rejects(addGoal({}, jenny), denied(403));
      for (const bad of [
        { stars: 0 },
        { stars: 101 },
        { stars: 1.5 },
        { stars: "10" },
        { counts: "sometimes" },
        { needed: undefined },
        { assignee: ownerId },
      ])
        await assert.rejects(addGoal(bad), denied(400), JSON.stringify(bad));
      await assert.rejects(
        jenny("/resources/" + maths, "PATCH", { version: 1, data: goalData() }),
        denied(403),
      );
      await assert.rejects(
        jenny("/resources/" + maths, "DELETE", {}),
        denied(403),
      );
      await assert.rejects(
        owner(`/resources/${maths}/complete`, "POST", {}),
        denied(400),
      );
    });

    await t.test(
      "each child sees their own goals and shared ones",
      async () => {
        const goals = async (who) =>
          (await who("/achievements")).goals.map((g) => g.id).sort();
        assert.deepEqual(await goals(jenny), [maths, shared].sort());
        assert.deepEqual(await goals(jimmy), [jimmyGoal, shared].sort());
        assert.deepEqual(await goals(adult), [maths, jimmyGoal, shared].sort());
      },
    );

    await t.test("goals stay out of the data every screen loads", async () => {
      for (const who of [owner, jenny, board, hall])
        assert.ok(
          (await who("/bootstrap")).resources.every((r) => r.kind !== "goal"),
        );
    });

    const first = await send(jenny, maths, {
      image: photo,
      note: " Chapter 3 ",
    });

    await t.test("locked screens and PIN sessions are refused", async () => {
      const refused = async (who) => {
        for (const [path, method, body] of [
          ["/achievements", "GET", {}],
          [
            "/achievements",
            "POST",
            {
              id: randomUUID(),
              goalId: maths,
              memberId: jennyId,
              mark: marks(18),
              testedOn: "2026-01-15",
            },
          ],
          ["/achievements/" + first, "PATCH", { version: 1, mark: marks(20) }],
          [`/achievements/${first}/photo`, "GET", {}],
          [`/achievements/${first}/photo`, "DELETE", {}],
          [`/achievements/${first}/withdraw`, "POST", { version: 1 }],
          [
            `/achievements/${first}/review`,
            "POST",
            { version: 1, action: "approve" },
          ],
          ["/resources", "POST", { kind: "goal", data: goalData() }],
          ["/resources/" + maths, "PATCH", { version: 1, data: goalData() }],
          ["/resources/" + maths, "DELETE", {}],
        ])
          await assert.rejects(
            who(path, method, body),
            (e) => [401, 403].includes(e.status),
            method + " " + path,
          );
      };
      await refused(board);
      await refused(hall);
      await owner("/pin", "POST", { pin: "837491" });
      await board("/unlock", "POST", { memberId: ownerId, pin: "837491" });
      assert.equal((await board("/bootstrap")).sessionKind, "pin");
      await refused(board);
      await board("/display", "POST", {});
      assert.equal((await find(jenny, first)).status, "waiting");
    });

    await t.test("turning rewards off hides everything", async () => {
      const refused = async (who) => {
        await assert.rejects(who("/achievements"), denied(403));
        await assert.rejects(who(`/achievements/${first}/photo`), denied(403));
      };
      const personal = (list) =>
        pool.query("UPDATE members SET allowed_modules=$1 WHERE id=$2", [
          list,
          jimmyId,
        ]);
      await personal(MODULES.filter((m) => m !== "rewards"));
      await refused(jimmy);
      await personal(null);
      const household = (list) =>
        pool.query("UPDATE household SET settings=settings||$1::jsonb", [
          { modules: list },
        ]);
      await household(MODULES.filter((m) => m !== "rewards"));
      await refused(owner);
      await household(MODULES);
    });

    await t.test("who may add a result, and for which goal", async () => {
      const result = await find(jenny, first);
      assert.deepEqual(result.mark, marks(18));
      assert.equal(result.note, "Chapter 3");
      assert.equal(result.tested_on, "2026-01-15");
      assert.equal(result.has_photo, true);
      assert.equal(result.goal_title, "Maths test");
      await assert.rejects(
        send(jenny, shared, { memberId: jimmyId }),
        denied(403),
      );
      await assert.rejects(send(jenny, jimmyGoal), denied(404));
      await assert.rejects(send(jenny, randomUUID()), denied(404));
      await assert.rejects(
        send(owner, shared, { memberId: ownerId }),
        denied(400),
      );
      await assert.rejects(send(owner, shared), denied(400));
      const later = new Date(Date.now() + 2 * 86400000)
        .toISOString()
        .slice(0, 10);
      for (const testedOn of [later, "2026-02-31", "yesterday", undefined])
        await assert.rejects(send(jenny, maths, { testedOn }), denied(400));
      const old = await addGoal({ title: "Old goal" });
      await owner("/resources/" + old, "DELETE", {});
      await assert.rejects(send(jenny, old), denied(404));
      const forKit = await send(owner, shared, {
        memberId: kidId,
        mark: { type: "grade", text: "Level 5" },
      });
      assert.equal((await find(adult, forKit)).member_id, kidId);
    });

    await t.test("sending the same result twice adds one", async () => {
      const body = {
        id: first,
        goalId: maths,
        mark: marks(18),
        testedOn: "2026-01-15",
        note: "Chapter 3",
        image: photo,
      };
      assert.equal(
        (await jenny("/achievements", "POST", body)).duplicate,
        true,
      );
      // Changed after a lost reply: say so, rather than drop the change.
      for (const change of [
        { mark: marks(19) },
        { note: "" },
        { testedOn: "2026-01-14" },
        { image: undefined },
      ])
        await assert.rejects(
          jenny("/achievements", "POST", { ...body, ...change }),
          { status: 409, message: /already sent/ },
        );
      await assert.rejects(
        jimmy("/achievements", "POST", {
          ...body,
          goalId: shared,
          mark: { type: "grade", text: "Level 4" },
        }),
        denied(409),
      );
    });

    await t.test("a sibling cannot reach a result or its photo", async () => {
      assert.equal(await find(jimmy, first), undefined);
      assert.deepEqual(
        (await jimmy("/achievements?member=" + jennyId)).results,
        [],
      );
      for (const [path, method, body] of [
        ["/photo", "GET", {}],
        ["", "PATCH", { version: 1, mark: marks(1), testedOn: "2026-01-15" }],
        ["/withdraw", "POST", { version: 1 }],
      ])
        await assert.rejects(
          jimmy("/achievements/" + first + path, method, body),
          denied(404),
        );
      const { binary } = await jenny(`/achievements/${first}/photo`);
      assert.equal(binary.type, "image/webp");
      assert.equal((await sharp(binary.bytes).metadata()).width, 60);
      assert.ok((await adult(`/achievements/${first}/photo`)).binary);
    });

    await t.test("changing a goal keeps what was promised", async () => {
      const goal = await addGoal(),
        id = await send(jenny, goal);
      await owner("/resources/" + goal, "PATCH", {
        version: 1,
        data: goalData({ stars: 1, needed: { type: "percent", value: 99 } }),
      });
      const result = await find(jenny, id);
      assert.equal(result.stars, 10);
      assert.deepEqual(result.needed, { type: "percent", value: 90 });
      const before = await balance(jennyId);
      await review(owner, id, { action: "approve" });
      assert.equal(await balance(jennyId), before + 10);
    });

    await t.test("send back, correct and send again", async () => {
      const id = await send(jenny, maths, { mark: marks(12) }),
        before = await balance(jennyId);
      await assert.rejects(
        review(owner, id, { action: "return", note: " " }),
        denied(400),
      );
      await review(owner, id, { action: "return", note: "Photo is blurry" });
      let result = await find(jenny, id);
      assert.equal(result.status, "returned");
      assert.equal(result.review_note, "Photo is blurry");
      assert.equal(await balance(jennyId), before);
      await assert.rejects(
        review(owner, id, { action: "approve", version: 2 }),
        denied(409),
      );
      const edit = (version, change = {}) =>
        jenny("/achievements/" + id, "PATCH", {
          version,
          mark: marks(19),
          testedOn: "2026-01-16",
          ...change,
        });
      await assert.rejects(edit(1), denied(409));
      await edit(2, { image: photo });
      result = await find(jenny, id);
      assert.equal(result.status, "waiting");
      assert.equal(result.has_photo, true);
      await edit(3);
      assert.equal((await find(jenny, id)).has_photo, true);
      await edit(4, { image: null });
      assert.equal((await find(jenny, id)).has_photo, false);
      // An adult who opened it before the last change must look again.
      await assert.rejects(
        review(owner, id, { action: "approve", version: 4 }),
        denied(409),
      );
      assert.equal(await balance(jennyId), before);
    });

    await t.test("an adult edits only results an adult added", async () => {
      const edit = (id) =>
        owner("/achievements/" + id, "PATCH", {
          version: 1,
          mark: marks(20),
          testedOn: "2026-01-15",
        });
      await assert.rejects(edit(await send(jenny, maths)), denied(403));
      const goal = await addGoal({ assignee: kidId }),
        id = await send(adult, goal, { memberId: kidId });
      await edit(id);
      await owner(`/achievements/${id}/withdraw`, "POST", { version: 2 });
    });

    await t.test("withdrawing deletes the photo for good", async () => {
      const id = await send(jenny, maths, { image: photo });
      await assert.rejects(
        jenny(`/achievements/${id}/photo`, "DELETE", {}),
        denied(403),
      );
      await jenny(`/achievements/${id}/withdraw`, "POST", { version: 1 });
      const stored = await pool.query(
        "SELECT 1 FROM achievement_photos WHERE result_id=$1",
        [id],
      );
      assert.equal(stored.rowCount, 0);
      assert.equal(await find(owner, id), undefined);
      await assert.rejects(
        review(owner, id, { action: "approve", version: 2 }),
        denied(409),
      );
    });

    await t.test("approval gives stars once and shows no mark", async () => {
      const before = await balance(jennyId);
      await assert.rejects(
        review(jenny, first, { action: "approve" }),
        denied(403),
      );
      await assert.rejects(review(owner, first, { action: "ok" }), denied(400));
      assert.deepEqual(await review(owner, first, { action: "approve" }), {
        ok: true,
        stars: 10,
      });
      assert.equal(await balance(jennyId), before + 10);
      const star = (await jimmy("/bootstrap")).completions.find(
        (c) => c.period === first,
      );
      assert.equal(star.title, "Maths test");
      assert.equal(star.stars, 10);
      assert.doesNotMatch(JSON.stringify(star), /mark|score|needed|note/);
      for (const attempt of [
        () => review(owner, first, { action: "approve", version: 2 }),
        () =>
          jenny("/achievements/" + first, "PATCH", {
            version: 2,
            mark: marks(20),
            testedOn: "2026-01-15",
          }),
        () => jenny(`/achievements/${first}/withdraw`, "POST", { version: 2 }),
      ])
        await assert.rejects(attempt, denied(409));
      await owner(`/achievements/${first}/photo`, "DELETE", {});
      await assert.rejects(jenny(`/achievements/${first}/photo`), denied(404));
      assert.equal(await balance(jennyId), before + 10);
    });

    await t.test("a mark below the goal needs a correction", async () => {
      const id = await send(jenny, maths, { mark: marks(17) }),
        before = await balance(jennyId);
      await assert.rejects(review(owner, id, { action: "approve" }), {
        status: 400,
        message: "This mark is below the goal.",
      });
      assert.equal(await balance(jennyId), before);
      await review(owner, id, { action: "approve", mark: marks(18) });
      const result = await find(jenny, id);
      assert.deepEqual(result.mark, marks(17));
      assert.deepEqual(result.corrected_mark, marks(18));
      assert.equal(result.reviewed_by, ownerId);
      assert.equal(await balance(jennyId), before + 10);
    });

    await t.test("two adults at once give stars once", async () => {
      const id = await send(jenny, maths),
        before = await balance(jennyId),
        done = await Promise.allSettled([
          review(owner, id, { action: "approve" }),
          review(adult, id, { action: "approve" }),
        ]);
      assert.deepEqual(done.map((d) => d.status).sort(), [
        "fulfilled",
        "rejected",
      ]);
      assert.equal(done.find((d) => d.reason).reason.status, 409);
      assert.equal(await balance(jennyId), before + 10);
    });

    await t.test("approving and withdrawing at once agree", async () => {
      for (let i = 0; i < 5; i++) {
        const id = await send(jenny, maths),
          before = await balance(jennyId);
        await Promise.allSettled([
          review(owner, id, { action: "approve" }),
          jenny(`/achievements/${id}/withdraw`, "POST", { version: 1 }),
        ]);
        const { status } = (
          await pool.query(
            "SELECT status FROM achievement_results WHERE id=$1",
            [id],
          )
        ).rows[0];
        assert.ok(["approved", "withdrawn"].includes(status));
        assert.equal(
          await balance(jennyId),
          before + (status === "approved" ? 10 : 0),
        );
      }
    });

    await t.test("a once goal gives stars once for each child", async () => {
      const level = { mark: { type: "grade", text: "Level 4" } },
        once = {
          status: 409,
          message: "Stars were already given for this goal.",
        },
        one = await send(jenny, shared, level),
        two = await send(jenny, shared, level),
        before = await balance(jennyId);
      const done = await Promise.allSettled([
        review(owner, one, { action: "approve" }),
        review(adult, two, { action: "approve" }),
      ]);
      assert.deepEqual(done.map((d) => d.status).sort(), [
        "fulfilled",
        "rejected",
      ]);
      const lost = done.findIndex((d) => d.reason);
      assert.equal(done[lost].reason.message, once.message);
      assert.equal((await find(jenny, [one, two][lost])).status, "waiting");
      assert.equal(await balance(jennyId), before + 25);
      await assert.rejects(send(jenny, shared, level), once);
      const goal = async (who) =>
        (await who("/achievements")).goals.find((g) => g.id === shared);
      assert.deepEqual((await goal(jenny)).earned_by, [jennyId]);
      assert.deepEqual((await goal(jimmy)).earned_by, []);
      const jimmyResult = await send(jimmy, shared, level);
      // The form sends the mark it shows, even when nobody changed it.
      await review(owner, jimmyResult, { action: "approve", ...level });
      assert.equal((await find(jimmy, jimmyResult)).corrected_mark, null);
      assert.equal(await balance(jimmyId), 25);
    });

    await t.test("a waiting result outlives its goal", async () => {
      const goal = await addGoal({ title: "Last term" }),
        id = await send(jenny, goal),
        before = await balance(jennyId);
      await owner("/resources/" + goal, "DELETE", {});
      await review(owner, id, { action: "approve" });
      assert.equal(await balance(jennyId), before + 10);
      assert.equal((await find(jenny, id)).goal_title, "Last term");
    });

    await t.test("nobody approves their own result", async () => {
      const id = await send(jimmy, jimmyGoal);
      await owner("/members/" + jimmyId, "PATCH", { role: "adult" });
      await assert.rejects(
        review(jimmy, id, { action: "approve" }),
        denied(403),
      );
      await owner("/members/" + jimmyId, "PATCH", { role: "child" });
      await jimmy(`/achievements/${id}/withdraw`, "POST", { version: 1 });
    });

    await t.test("exports hold only that person's results", async () => {
      const id = await send(jenny, maths, { image: photo }),
        mine = await jenny("/export"),
        theirs = await jimmy("/export"),
        goals = (data) =>
          data.resources.filter((r) => r.kind === "goal").map((r) => r.id);
      const exported = mine.achievements.find((r) => r.id === id);
      assert.deepEqual(exported.mark, marks(18));
      assert.equal(
        (await sharp(Buffer.from(exported.photo, "base64")).metadata()).format,
        "webp",
      );
      assert.ok(mine.achievements.every((r) => r.member_id === jennyId));
      assert.ok(theirs.achievements.every((r) => r.member_id === jimmyId));
      assert.ok(!goals(mine).includes(jimmyGoal));
      assert.ok(!goals(theirs).includes(maths));
      assert.ok(goals(await owner("/export")).includes(jimmyGoal));
      // On a wall screen, even the account password does not bring them out.
      await jenny("/pin", "POST", { pin: "615243" });
      await board("/unlock", "POST", { memberId: jennyId, pin: "615243" });
      await board("/reauth", "POST", { password: PASSWORD });
      const shown = await board("/export");
      assert.equal(shown.member.id, jennyId);
      assert.deepEqual(shown.achievements, []);
      assert.deepEqual(goals(shown), []);
      await board("/display", "POST", {});
    });

    await t.test("pages hold 20, waiting first for adults", async () => {
      await pool.query("DELETE FROM achievement_results");
      // Saved in one statement, so they share a time and only ids differ.
      await pool.query(
        `INSERT INTO achievement_results(id,goal_id,member_id,added_by,mark,needed,stars,counts,tested_on,status)
         SELECT gen_random_uuid(),$1,$2,$2,'{"type":"percent","value":95}','{"type":"percent","value":90}',10,'every','2026-01-15',
          CASE WHEN n%9=0 THEN 'waiting' ELSE 'returned' END FROM generate_series(1,45) n`,
        [maths, jennyId],
      );
      for (const who of [owner, jenny]) {
        const sizes = [],
          all = [];
        let before = "";
        do {
          const page = await who(
            "/achievements?member=" +
              jennyId +
              (before && "&before=" + encodeURIComponent(before)),
          );
          sizes.push(page.results.length);
          all.push(...page.results);
          before = page.next;
        } while (before);
        assert.deepEqual(sizes, [20, 20, 5]);
        assert.equal(new Set(all.map((r) => r.id)).size, 45);
        if (who === owner)
          assert.deepEqual(
            all.slice(0, 6).map((r) => r.status),
            [...Array(5).fill("waiting"), "returned"],
          );
      }
      for (const bad of ["x", "1,2026-01-01", "0,2026-02-31T00:00:00.000Z,x"])
        await assert.rejects(
          owner("/achievements?before=" + encodeURIComponent(bad)),
          denied(400),
        );
      await assert.rejects(owner("/achievements?member=x"), denied(400));
    });
  },
);
