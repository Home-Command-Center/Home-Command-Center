import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { seal, unseal, eventPayload, providerConfig } from "./calendars.mjs";
test("provider credentials are encrypted and authenticated with a separate server key", () => {
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  const secret = {
      access_token: "example-token",
      refresh_token: "example-refresh",
    },
    wrapped = seal(secret);
  assert.equal(JSON.stringify(wrapped).includes("example-token"), false);
  assert.deepEqual(unseal(wrapped), secret);
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  assert.throws(() => unseal(wrapped));
  delete process.env.TOKEN_ENCRYPTION_KEY;
  assert.throws(() => seal(secret));
});
test("Google and Microsoft events include stable retry identifiers and fallback attendees", () => {
  const r = {
    id: "3c6abff0-6f85-44c5-8ad7-94ec7588a961",
    data: {
      title: "Practice",
      start: "2026-12-09T16:00:00Z",
      body: "Bring shoes",
      location: "School",
    },
  };
  const google = eventPayload("google", r, ["parent@example.test"]);
  assert.equal(google.id, r.id.replaceAll("-", ""));
  assert.equal(google.attendees[0].email, "parent@example.test");
  assert.equal(google.end.dateTime, "2026-12-09T17:00:00.000Z");
  const ms = eventPayload("microsoft", r, ["parent@example.test"]);
  assert.equal(ms.transactionId, r.id);
  assert.equal(ms.start.timeZone, "UTC");
  assert.equal(ms.attendees[0].emailAddress.address, "parent@example.test");
});
test("providers are unavailable without deployment credentials", () => {
  const keys = [
      "TOKEN_ENCRYPTION_KEY",
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "MICROSOFT_CLIENT_ID",
      "MICROSOFT_CLIENT_SECRET",
      "PUBLIC_URL",
    ],
    previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    assert.deepEqual(providerConfig(), {
      caldav: false,
      google: false,
      microsoft: false,
    });
  } finally {
    for (const key of keys)
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
  }
});

test("people who declined are not counted as invited", async () => {
  const { eventKey, invitedEmails } = await import("./calendars.mjs");
  assert.deepEqual(
    invitedEmails("google", {
      attendees: [
        { email: "Kid@Example.test", responseStatus: "accepted" },
        { email: "no@example.test", responseStatus: "declined" },
        { displayName: "No address" },
      ],
    }),
    ["kid@example.test"],
  );
  assert.deepEqual(
    invitedEmails("microsoft", {
      attendees: [
        { emailAddress: { address: "kid@example.test" }, status: {} },
        {
          emailAddress: { address: "no@example.test" },
          status: { response: "declined" },
        },
      ],
    }),
    ["kid@example.test"],
  );
  assert.deepEqual(invitedEmails("google", {}), []);
  assert.equal(eventKey({ remoteId: "a_1", series: "a" }), "a");
  assert.equal(eventKey({ remoteId: "b" }), "b");
});
