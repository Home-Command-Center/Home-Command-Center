import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import sharp from "sharp";
import { createApi } from "./api.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";
test(
  "invitation modules/PIN, avatar ownership/cache and password-locked calendar modes enforce server boundaries",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const root = new pg.Pool(),
      schema = "refine_" + randomUUID().replaceAll("-", "");
    await root.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({ options: "-c search_path=" + schema });
    t.after(async () => {
      await pool.end();
      await root.query(`DROP SCHEMA ${schema} CASCADE`);
      await root.end();
    });
    await migrate(pool);
    let calls = 0;
    const api = createApi(pool, {
        avatarTransport: async () => {
          calls++;
          return new Response(null, { status: 404 });
        },
        // Synthetic weather service: every town resolves, always 21 degrees.
        weatherTransport: async (url) =>
          Response.json(
            url.includes("geocoding")
              ? {
                  results: [
                    {
                      name: new URL(url).searchParams.get("name"),
                      country_code: "XX",
                      latitude: url.length % 50,
                      longitude: 10,
                    },
                  ],
                }
              : {
                  current: { temperature_2m: 21, weather_code: 0, is_day: 1 },
                  daily: { temperature_2m_max: [24], temperature_2m_min: [15] },
                  utc_offset_seconds: 19800,
                },
          ),
      }),
      owner = client(api),
      joined = client(api),
      password = "synthetic refinement password";
    await owner("/setup", "POST", {
      setupToken: await initializeSetup(pool),
      name: "Owner",
      household: "Fixture",
      email: "owner@example.test",
      password,
    });
    const initial = await owner("/bootstrap");
    assert.equal(initial.display, false);
    assert.equal(initial.displayMode, "hub");
    const ownerId = initial.me.id;
    const invite = await owner("/invitations", "POST", {
      role: "adult",
      modules: ["lists"],
    });
    await assert.rejects(
      joined("/join", "POST", {
        token: invite.token,
        name: "Joined",
        email: "joined@example.test",
        password,
      }),
      (e) => e.status === 400,
    );
    await joined("/join", "POST", {
      token: invite.token,
      name: "Joined",
      email: "joined@example.test",
      password,
      pin: "123456",
      modules: ["vault"],
    });
    const boot = await joined("/bootstrap"),
      joinedId = boot.me.id;
    assert.deepEqual(boot.me.allowed_modules, ["lists"]);
    assert.equal(boot.members.find((m) => m.id === joinedId).has_pin, true);
    await assert.rejects(joined("/vault"), (e) => e.status === 403);
    await assert.rejects(
      joined("/resources", "POST", {
        kind: "note",
        data: { title: "Blocked" },
      }),
      (e) => e.status === 403,
    );
    await assert.rejects(joined("/providers"), (e) => e.status === 403);
    const image = (await owner("/members/" + ownerId + "/avatar")).binary;
    assert.equal(image.type, "image/svg+xml");
    await owner("/members/" + ownerId + "/avatar");
    assert.equal(calls, 1);
    const photo = await sharp({
      create: { width: 30, height: 30, channels: 3, background: "red" },
    })
      .png()
      .toBuffer();
    await owner("/members/" + ownerId + "/avatar", "PUT", {
      source: "upload",
      image: photo.toString("base64"),
    });
    assert.equal(
      (await owner("/members/" + ownerId + "/avatar")).binary.type,
      "image/webp",
    );
    await assert.rejects(
      joined("/members/" + ownerId + "/avatar", "PUT", {
        source: "illustration",
      }),
      (e) => e.status === 403,
    );
    // Weather: home town plus named other places, admin only.
    assert.deepEqual(await owner("/weather"), {
      configured: false,
      places: [],
    });
    await owner("/weather/location", "PUT", {
      place: "Hometown",
      places: [{ name: "Grandma's home", query: "Faraway" }],
    });
    const w = await owner("/weather");
    assert.equal(w.temperature, 21);
    assert.equal(w.places[0].name, "Grandma's home");
    assert.equal(w.places[0].offset, 19800);
    await assert.rejects(
      owner("/weather/location", "PUT", {
        place: "Hometown",
        places: Array.from({ length: 4 }, (_, i) => ({
          name: "P" + i,
          query: "T",
        })),
      }),
      (e) => e.status === 400,
    );
    await assert.rejects(
      joined("/weather/location", "PUT", { place: "Elsewhere" }),
      (e) => e.status === 403,
    );
    // M4-7: emoji and initials pictures, and children default to initials.
    await owner("/members/" + ownerId + "/avatar", "PUT", {
      source: "emoji",
      emoji: "🦊",
    });
    assert.match(
      (await owner("/members/" + ownerId + "/avatar")).binary.bytes.toString(),
      /🦊/,
    );
    await assert.rejects(
      owner("/members/" + ownerId + "/avatar", "PUT", {
        source: "emoji",
        emoji: "<svg>",
      }),
      (e) => e.status === 400,
    );
    await owner("/members/" + ownerId + "/avatar", "PUT", {
      source: "initials",
    });
    assert.match(
      (await owner("/members/" + ownerId + "/avatar")).binary.bytes.toString(),
      /<\/text>/,
    );
    const kidId = (
      await owner("/members", "POST", { name: "Little John", pin: "381947" })
    ).id;
    assert.match(
      (await owner("/members/" + kidId + "/avatar")).binary.bytes.toString(),
      />LJ<\/text>/,
    );
    await owner("/display/mode", "POST", {
      theme: "industrial",
      mode: "calendar",
      remember: "yes",
      email: "owner@example.test",
      password,
    });
    const wall = await owner("/bootstrap");
    assert.equal(wall.me, null);
    assert.equal(wall.displayMode, "calendar");
    // The wall strip reads the home weather, without the other named places.
    const wallWeather = await owner("/weather");
    assert.equal(wallWeather.temperature, 21);
    assert.deepEqual(wallWeather.places, []);
    await assert.rejects(
      owner("/weather/location", "PUT", { place: "Elsewhere" }),
      (e) => e.status === 403,
    );
    assert.equal(wall.deviceTheme, "industrial");
    assert.equal((await owner("/bootstrap")).deviceTheme, "industrial");
    assert.deepEqual(wall.household.settings.modules, ["calendar"]);
    for (const [path, method, body] of [
      ["/vault", "GET", {}],
      ["/logout", "POST", {}],
      ["/unlock", "POST", { memberId: ownerId, pin: "123456" }],
      [
        "/resources",
        "POST",
        { kind: "list", data: { title: "Forbidden", items: [] } },
      ],
    ])
      await assert.rejects(owner(path, method, body), (e) => e.status === 403);
    await assert.rejects(
      owner("/display/mode", "POST", {
        mode: "hub",
        email: "owner@example.test",
        password: "incorrect password",
      }),
      (e) => e.status === 401,
    );
    await pool.query("UPDATE household SET settings=settings || $1::jsonb", [
      JSON.stringify({ theme: "sunset-coral" }),
    ]);
    await assert.rejects(
      owner("/display/mode", "POST", {
        mode: "hub",
        theme: "unknown",
        password,
      }),
      (e) => e.status === 400,
    );
    await owner("/display/mode", "POST", {
      mode: "hub",
      email: "owner@example.test",
      password,
    });
    const web = await owner("/bootstrap");
    assert.equal(web.me.id, ownerId);
    assert.equal(web.display, false);
    assert.equal(web.displayMode, "hub");
    assert.equal(web.deviceTheme, "sunset-coral");
    assert.equal((await owner("/bootstrap")).deviceTheme, "sunset-coral");
    await owner("/display/mode", "POST", {
      mode: "board",
      email: "owner@example.test",
      password,
    });
    // Without "remember" the Board shows for this visit only.
    const visit = await owner("/bootstrap");
    assert.equal(visit.display, true);
    assert.equal(visit.displayMode, "board");
    await owner("/display/mode", "POST", {
      mode: "board",
      remember: "yes",
      email: "owner@example.test",
      password,
    });
    assert.equal((await owner("/bootstrap")).displayMode, "board");
  },
);
