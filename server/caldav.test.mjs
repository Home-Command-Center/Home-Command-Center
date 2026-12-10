import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allowedDavUrl,
  davTransport,
  canWriteDav,
  davEvent,
  parseDavObjects,
  listDav,
  writeDav,
} from "./caldav.mjs";
test("CalDAV transport permits provider hosts and blocks arbitrary destinations and credential URLs", () => {
  assert.equal(
    allowedDavUrl("https://p42-caldav.icloud.com/123/calendars/").hostname,
    "p42-caldav.icloud.com",
  );
  assert.throws(() => allowedDavUrl("http://caldav.icloud.com"));
  assert.throws(() => allowedDavUrl("https://127.0.0.1"));
  assert.throws(() => allowedDavUrl("https://caldav.icloud.com.evil.test"));
  assert.throws(() => allowedDavUrl("https://user:password@caldav.icloud.com"));
});
test("redirects are validated before any credentials reach a different service", async () => {
  let calls = 0;
  const fetch = davTransport(async () => {
    calls++;
    return new Response(null, {
      status: 302,
      headers: { location: "https://127.0.0.1/secret" },
    });
  });
  await assert.rejects(() =>
    fetch("https://caldav.icloud.com", {
      headers: { authorization: "Basic test" },
    }),
  );
  assert.equal(calls, 1);
});
test("CalDAV rejects XML entity declarations and requires explicit write privileges", async () => {
  const fetch = davTransport(async () => new Response("<!DOCTYPE x><x/>"));
  await assert.rejects(() => fetch("https://caldav.icloud.com"));
  assert.equal(canWriteDav({ privilege: [{ read: {} }] }), false);
  assert.equal(canWriteDav({ privilege: [{ write: {} }] }), true);
  assert.equal(canWriteDav(undefined), false);
});
test("iCalendar generation escapes user content and round trips UTC event dates", () => {
  const resource = {
    id: "8741ea48-054c-427e-94d4-57d6b767ef4d",
    version: 2,
    data: {
      title: "Dinner, together;\nBring plates",
      body: "A note with commas, and newlines\nAnother line",
      start: "2026-12-10T18:00:00Z",
      end: "2026-12-10T19:00:00Z",
    },
  };
  const ics = davEvent(resource);
  const parsed = parseDavObjects([
    { url: "https://caldav.icloud.com/test.ics", data: ics },
  ]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, resource.data.title);
  assert.equal(parsed[0].start, "2026-12-10T18:00:00.000Z");
  assert.equal(parsed[0].end, "2026-12-10T19:00:00.000Z");
});
test("discovery preserves read-only permissions and creation reuses an identical prior write", async () => {
  const secret = {},
    base = "https://caldav.icloud.com/calendars/family/",
    resource = {
      id: "8741ea48-054c-427e-94d4-57d6b767ef4d",
      version: 1,
      data: { title: "Practice", start: "2026-12-10T18:00:00Z" },
    };
  const url = base + resource.id + ".ics";
  let creates = 0;
  const make = async () => ({
    fetchCalendars: async () => [
      {
        url: base,
        displayName: "Family",
        projectedProps: {
          currentUserPrivilegeSet: { privilege: { read: {} } },
        },
      },
    ],
    createCalendarObject: async (options) => {
      creates++;
      assert.equal(options.filename, resource.id + ".ics");
      return new Response(null, { status: 412 });
    },
    fetchCalendarObjects: async () => [
      { url, data: davEvent(resource), etag: '"version-one"' },
    ],
  });
  assert.equal((await listDav(secret, make))[0].writable, false);
  assert.deepEqual(await writeDav(secret, base, resource, null, null, make), {
    id: url,
    etag: '"version-one"',
  });
  assert.equal(creates, 1);
  const changed = async () => ({
    ...(await make()),
    fetchCalendarObjects: async () => [
      {
        url,
        data: davEvent({
          ...resource,
          data: { ...resource.data, title: "Changed outside app" },
        }),
        etag: '"version-two"',
      },
    ],
  });
  await assert.rejects(
    () => writeDav(secret, base, resource, null, null, changed),
    /external event changed/,
  );
});
