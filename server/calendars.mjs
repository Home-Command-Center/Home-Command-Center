import {
  allowedDavUrl,
  listDav,
  readDav,
  writeDav,
  deleteDav,
} from "./caldav.mjs";
import {
  randomUUID,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { token, digest, cookie, sessionCookie, rateLimit } from "./auth.mjs";

export const providerConfig = () => ({
  caldav:
    Buffer.from(process.env.TOKEN_ENCRYPTION_KEY || "", "base64").length === 32,
  google: !!(
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.PUBLIC_URL
  ),
  microsoft: !!(
    process.env.MICROSOFT_CLIENT_ID &&
    process.env.MICROSOFT_CLIENT_SECRET &&
    process.env.PUBLIC_URL
  ),
});
const error = (status, message) => {
  const e = new Error(message);
  e.status = status;
  throw e;
};
function encryptionKey() {
  const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY || "", "base64");
  if (key.length !== 32)
    error(
      503,
      "Configure a 32-byte TOKEN_ENCRYPTION_KEY before connecting calendars.",
    );
  return key;
}
export function seal(data) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv),
    encrypted = Buffer.concat([
      cipher.update(JSON.stringify(data), "utf8"),
      cipher.final(),
    ]);
  return {
    iv: iv.toString("base64"),
    ciphertext: encrypted.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}
export function unseal(data) {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(data.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(data.tag, "base64"));
  return JSON.parse(
    Buffer.concat([
      decipher.update(Buffer.from(data.ciphertext, "base64")),
      decipher.final(),
    ]).toString(),
  );
}
function config(provider) {
  if (!providerConfig()[provider])
    error(503, "This calendar provider is not configured on this server.");
  const google = provider === "google";
  return {
    authorize: google
      ? "https://accounts.google.com/o/oauth2/v2/auth"
      : "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    token: google
      ? "https://oauth2.googleapis.com/token"
      : "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    clientId: process.env[google ? "GOOGLE_CLIENT_ID" : "MICROSOFT_CLIENT_ID"],
    clientSecret:
      process.env[google ? "GOOGLE_CLIENT_SECRET" : "MICROSOFT_CLIENT_SECRET"],
    redirect:
      process.env.PUBLIC_URL.replace(/\/$/, "") +
      "/api/oauth/" +
      provider +
      "/callback",
  };
}
async function remote(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const e = new Error(
      `Calendar provider request failed (${response.status}). Reconnect if permission was revoked.`,
    );
    e.status = 502;
    e.remoteStatus = response.status;
    throw e;
  }
  return data;
}
const googleRoot = "https://www.googleapis.com/calendar/v3",
  graphRoot = "https://graph.microsoft.com/v1.0";
/** Repeats of one event share a key, so people are chosen once for them all. */
export const eventKey = (e) => e.series || e.remoteId;
/** Everyone invited to a provider's event, except people who said no. */
export function invitedEmails(provider, event) {
  return (event.attendees || [])
    .filter((x) =>
      provider === "google"
        ? x.responseStatus !== "declined"
        : x.status?.response !== "declined",
    )
    .map((x) => (provider === "google" ? x.email : x.emailAddress?.address))
    .filter((x) => typeof x === "string")
    .map((x) => x.toLowerCase());
}
/** `update` also clears the form an existing Google event had before. */
export function eventPayload(provider, r, attendees = [], update = false) {
  const d = r.data,
    start = new Date(d.start).toISOString(),
    end = d.end
      ? new Date(d.end).toISOString()
      : new Date(Date.parse(d.start) + 3600000).toISOString();
  const at = (time) =>
    d.allDay
      ? { date: time.slice(0, 10), ...(update && { dateTime: null }) }
      : { dateTime: time, ...(update && { date: null }) };
  return provider === "google"
    ? {
        id: r.id.replaceAll("-", ""),
        summary: d.title,
        description: d.body || "",
        location: d.location || "",
        start: at(start),
        end: at(end),
        attendees: attendees.map((email) => ({ email })),
      }
    : {
        subject: d.title,
        body: { contentType: "text", content: d.body || "" },
        location: { displayName: d.location || "" },
        isAllDay: !!d.allDay,
        start: { dateTime: start.replace("Z", ""), timeZone: "UTC" },
        end: { dateTime: end.replace("Z", ""), timeZone: "UTC" },
        transactionId: r.id,
        attendees: attendees.map((address) => ({
          emailAddress: { address },
          type: "required",
        })),
      };
}
export function calendarService(pool) {
  const q = (s, a) => pool.query(s, a);
  async function access(connection) {
    let secret = unseal(connection.secret);
    if (secret.expires_at > Date.now() + 60000) return secret.access_token;
    const c = config(connection.provider);
    if (!secret.refresh_token)
      error(401, "Reconnect this calendar to renew access.");
    const fresh = await remote(c.token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: secret.refresh_token,
        client_id: c.clientId,
        client_secret: c.clientSecret,
      }),
    });
    secret = {
      ...secret,
      ...fresh,
      expires_at: Date.now() + Number(fresh.expires_in || 3600) * 1000,
    };
    await q("UPDATE calendar_connections SET secret=$1 WHERE id=$2", [
      seal(secret),
      connection.id,
    ]);
    return secret.access_token;
  }
  async function call(connection, path, method = "GET", body) {
    return remote(
      (connection.provider === "google" ? googleRoot : graphRoot) + path,
      {
        method,
        headers: {
          Authorization: "Bearer " + (await access(connection)),
          ...(connection.provider === "microsoft"
            ? { Prefer: 'outlook.timezone="UTC"' }
            : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
  }
  async function list(connection) {
    if (connection.provider === "caldav") {
      for (const cal of await listDav(unseal(connection.secret)))
        await q(
          "INSERT INTO connected_calendars(id,connection_id,member_id,remote_id,name,writable) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(connection_id,remote_id) DO UPDATE SET name=excluded.name,writable=excluded.writable",
          [
            randomUUID(),
            connection.id,
            connection.member_id,
            cal.id,
            cal.name,
            cal.writable,
          ],
        );
      return;
    }
    const g = connection.provider === "google",
      data = await call(
        connection,
        g ? "/users/me/calendarList?maxResults=250" : "/me/calendars?$top=100",
      );
    const calendars = (g ? data.items : data.value) || [];
    for (const c of calendars)
      await q(
        `INSERT INTO connected_calendars(id,connection_id,member_id,remote_id,name,writable) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(connection_id,remote_id) DO UPDATE SET name=excluded.name,writable=excluded.writable`,
        [
          randomUUID(),
          connection.id,
          connection.member_id,
          c.id,
          g ? c.summary : c.name,
          g ? ["owner", "writer"].includes(c.accessRole) : c.canEdit === true,
        ],
      );
  }
  /** Swaps invited addresses for family members; other addresses are not kept. */
  async function withPeople(events) {
    const members = new Map(
      (
        await q(
          "SELECT id,lower(email) AS email FROM members WHERE email IS NOT NULL AND disabled_at IS NULL",
        )
      ).rows.map((m) => [m.email, m.id]),
    );
    return events.map(({ emails = [], ...event }) => ({
      ...event,
      people: [...new Set(emails.map((x) => members.get(x)).filter(Boolean))],
    }));
  }
  async function readCalendar(calendar, connection) {
    if (connection.provider === "caldav") {
      const events = await readDav(
        unseal(connection.secret),
        calendar.remote_id,
        new Date(Date.now() - 30 * 86400000).toISOString(),
        new Date(Date.now() + 180 * 86400000).toISOString(),
      );
      await q(
        "UPDATE connected_calendars SET events=$1,synced_at=now(),error=NULL WHERE id=$2",
        [JSON.stringify(await withPeople(events)), calendar.id],
      );
      return;
    }
    const g = connection.provider === "google",
      from = new Date(Date.now() - 30 * 86400000).toISOString(),
      until = new Date(Date.now() + 180 * 86400000).toISOString();
    const data = await call(
      connection,
      g
        ? `/calendars/${encodeURIComponent(calendar.remote_id)}/events?singleEvents=true&orderBy=startTime&maxResults=2500&timeMin=${encodeURIComponent(from)}&timeMax=${encodeURIComponent(until)}`
        : `/me/calendars/${encodeURIComponent(calendar.remote_id)}/calendarView?startDateTime=${encodeURIComponent(from)}&endDateTime=${encodeURIComponent(until)}&$top=1000`,
    );
    const events = (g ? data.items || [] : data.value || [])
      .filter((e) => e.status !== "cancelled" && !e.isCancelled)
      .map((e) => ({
        remoteId: e.id,
        series: g ? e.recurringEventId : e.seriesMasterId || undefined,
        emails: invitedEmails(connection.provider, e),
        allDay: g ? !!e.start?.date : !!e.isAllDay,
        date: g
          ? e.start?.date
          : e.isAllDay
            ? e.start?.dateTime?.slice(0, 10)
            : undefined,
        title: g ? e.summary : e.subject,
        body: g ? e.description : e.bodyPreview,
        start: g
          ? e.start?.dateTime || e.start?.date + "T00:00:00Z"
          : e.start?.dateTime +
            (e.start?.timeZone === "UTC" && !e.start?.dateTime.endsWith("Z")
              ? "Z"
              : ""),
        end: g
          ? e.end?.dateTime || e.end?.date + "T00:00:00Z"
          : e.end?.dateTime +
            (e.end?.timeZone === "UTC" && !e.end?.dateTime.endsWith("Z")
              ? "Z"
              : ""),
        location: g ? e.location : e.location?.displayName,
      }));
    await q(
      "UPDATE connected_calendars SET events=$1,synced_at=now(),error=NULL WHERE id=$2",
      [JSON.stringify(await withPeople(events)), calendar.id],
    );
  }
  async function refresh(memberId) {
    const connections = (
      await q("SELECT * FROM calendar_connections WHERE member_id=$1", [
        memberId,
      ])
    ).rows;
    const failures = [];
    for (const c of connections) {
      try {
        await list(c);
        for (const cal of (
          await q("SELECT * FROM connected_calendars WHERE connection_id=$1", [
            c.id,
          ])
        ).rows)
          try {
            await readCalendar(cal, c);
          } catch (e) {
            await q("UPDATE connected_calendars SET error=$1 WHERE id=$2", [
              e.message,
              cal.id,
            ]);
            failures.push(e.message);
          }
      } catch (e) {
        failures.push(e.message);
      }
    }
    return { ok: !failures.length, errors: failures };
  }
  async function deliver(resource, actorId) {
    const targets = [
        ...new Set(
          resource.data.participants?.length
            ? resource.data.participants
            : [actorId],
        ),
      ],
      destinations = [],
      unresolved = [];
    for (const memberId of targets) {
      const calendar = (
        await q(
          `SELECT cal.*,c.provider,c.secret FROM connected_calendars cal JOIN calendar_connections c ON c.id=cal.connection_id WHERE cal.member_id=$1 AND cal.writable=true AND (cal.member_id=$2 OR cal.household_writes=true) ORDER BY cal.id LIMIT 1`,
          [memberId, actorId],
        )
      ).rows[0];
      if (calendar) destinations.push({ memberId, calendar });
      else unresolved.push(memberId);
    }
    const recipients = unresolved.length
      ? (
          await q(
            "SELECT id,email FROM members WHERE id=ANY($1::uuid[]) AND email IS NOT NULL",
            [unresolved],
          )
        ).rows
      : [];
    let sender = destinations.find(
      (d) => d.calendar.provider !== "caldav",
    )?.calendar;
    if (!sender && recipients.length) {
      sender = (
        await q(
          `SELECT cal.*,c.provider,c.secret FROM connected_calendars cal JOIN calendar_connections c ON c.id=cal.connection_id WHERE cal.member_id=$1 AND cal.writable=true AND c.provider<>'caldav' ORDER BY cal.id LIMIT 1`,
          [actorId],
        )
      ).rows[0];
      if (sender) destinations.push({ memberId: actorId, calendar: sender });
    }
    const results = [];
    let invited = false;
    for (const { memberId, calendar } of destinations) {
      const connection = {
        id: calendar.connection_id,
        provider: calendar.provider,
        secret: calendar.secret,
      };
      await q(
        "INSERT INTO calendar_deliveries(resource_id,calendar_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [resource.id, calendar.id],
      );
      try {
        const existing = (
          await q(
            "SELECT * FROM calendar_deliveries WHERE resource_id=$1 AND calendar_id=$2",
            [resource.id, calendar.id],
          )
        ).rows[0];
        if (existing.version >= resource.version) {
          results.push({ memberId, status: "written" });
          if (calendar.id === sender?.id) invited = true;
          continue;
        }
        if (calendar.provider === "caldav") {
          const result = await writeDav(
            unseal(calendar.secret),
            calendar.remote_id,
            resource,
            existing.remote_id,
            existing.remote_etag,
          );
          await q(
            "UPDATE calendar_deliveries SET remote_id=$1,remote_etag=$2,version=$3,error=NULL,updated_at=now() WHERE resource_id=$4 AND calendar_id=$5",
            [
              result.id,
              result.etag,
              resource.version,
              resource.id,
              calendar.id,
            ],
          );
          results.push({ memberId, status: "written" });
          continue;
        }
        const base =
          calendar.provider === "google"
            ? `/calendars/${encodeURIComponent(calendar.remote_id)}/events`
            : `/me/calendars/${encodeURIComponent(calendar.remote_id)}/events`;
        const attendeeEmails =
          calendar.id === sender?.id ? recipients.map((m) => m.email) : [];
        const payload = eventPayload(
          calendar.provider,
          resource,
          attendeeEmails,
          !!existing.remote_id,
        );
        if (existing.remote_id) {
          delete payload.id;
          delete payload.transactionId;
        }
        let result;
        const suffix = calendar.provider === "google" ? "?sendUpdates=all" : "";
        try {
          result = await call(
            connection,
            base +
              (existing.remote_id
                ? "/" + encodeURIComponent(existing.remote_id)
                : "") +
              suffix,
            existing.remote_id ? "PATCH" : "POST",
            payload,
          );
        } catch (e) {
          if (calendar.provider === "google" && !existing.remote_id) {
            const found = await call(
              connection,
              base + "/" + resource.id.replaceAll("-", ""),
              "GET",
            );
            const update = eventPayload(
              calendar.provider,
              resource,
              attendeeEmails,
              true,
            );
            delete update.id;
            result = await call(
              connection,
              base + "/" + found.id + suffix,
              "PATCH",
              update,
            );
          } else throw e;
        }
        await q(
          "UPDATE calendar_deliveries SET remote_id=$1,version=$2,error=NULL,updated_at=now() WHERE resource_id=$3 AND calendar_id=$4",
          [result.id, resource.version, resource.id, calendar.id],
        );
        results.push({ memberId, status: "written" });
        if (calendar.id === sender?.id) invited = true;
      } catch (e) {
        await q(
          "UPDATE calendar_deliveries SET error=$1,updated_at=now() WHERE resource_id=$2 AND calendar_id=$3",
          [e.message, resource.id, calendar.id],
        );
        results.push({ memberId, status: "failed", error: e.message });
      }
    }
    for (const memberId of unresolved)
      results.push({
        memberId,
        status:
          invited && recipients.some((m) => m.id === memberId)
            ? "invited"
            : "invitation-needed",
      });
    return { results };
  }

  async function cancel(resource, actorId) {
    const copies = (
      await q(
        "SELECT d.*,cal.remote_id AS calendar_remote_id,cal.member_id,cal.household_writes,c.id AS connection_id,c.provider,c.secret FROM calendar_deliveries d JOIN connected_calendars cal ON cal.id=d.calendar_id JOIN calendar_connections c ON c.id=cal.connection_id WHERE d.resource_id=$1 AND d.remote_id IS NOT NULL",
        [resource.id],
      )
    ).rows;
    for (const copy of copies) {
      if (copy.member_id !== actorId && !copy.household_writes)
        error(
          403,
          "A calendar owner has revoked household write access. Ask them to cancel this appointment or disconnect its calendar first.",
        );
      if (copy.provider === "caldav")
        await deleteDav(unseal(copy.secret), copy.remote_id, copy.remote_etag);
      else {
        const path =
          copy.provider === "google"
            ? `/calendars/${encodeURIComponent(copy.calendar_remote_id)}/events/${encodeURIComponent(copy.remote_id)}?sendUpdates=all`
            : `/me/calendars/${encodeURIComponent(copy.calendar_remote_id)}/events/${encodeURIComponent(copy.remote_id)}`;
        try {
          await call(
            {
              id: copy.connection_id,
              provider: copy.provider,
              secret: copy.secret,
            },
            path,
            "DELETE",
          );
        } catch (e) {
          if (e.remoteStatus !== 404) throw e;
        }
      }
      await q(
        "UPDATE calendar_deliveries SET remote_id=NULL,remote_etag=NULL,version=0,error=NULL WHERE resource_id=$1 AND calendar_id=$2",
        [resource.id, copy.calendar_id],
      );
    }
  }
  async function refreshAll() {
    const lock = await pool.connect();
    try {
      if (
        !(await lock.query("SELECT pg_try_advisory_lock(948200) AS acquired"))
          .rows[0].acquired
      )
        return;
      for (const m of (
        await q("SELECT DISTINCT member_id FROM calendar_connections")
      ).rows) {
        try {
          await refresh(m.member_id);
        } catch (e) {
          console.warn(
            "A connected calendar could not be refreshed:",
            e.message,
          );
        }
      }
    } finally {
      await lock.query("SELECT pg_advisory_unlock(948200)");
      lock.release();
    }
  }
  return {
    refresh,
    refreshAll,
    cancel,
    deliver,
    async route(req, res, path, b, a) {
      const method = req.method,
        url = new URL(req.url, "http://localhost");
      if (path === "/api/providers" && method === "GET")
        return { providers: providerConfig() };
      const start = path.match(/^\/api\/oauth\/(google|microsoft)\/start$/);
      if (start && method === "POST") {
        const provider = start[1],
          purpose =
            b.purpose === "login" && provider === "google"
              ? "login"
              : "calendar";
        if (purpose === "calendar" && !a?.member)
          error(401, "Sign in before connecting a calendar.");
        if (purpose === "calendar") encryptionKey();
        rateLimit("oauth:" + req.socket.remoteAddress, 12);
        const c = config(provider),
          state = token(),
          verifier = token();
        await q("DELETE FROM oauth_states WHERE expires_at<now()");
        await q(
          `INSERT INTO oauth_states(state_hash,member_id,provider,purpose,verifier,expires_at,session_hash,display_hash) VALUES($1,$2,$3,$4,$5,now()+interval '10 minutes',$6,$7)`,
          [
            digest(state),
            a?.member?.id || null,
            provider,
            purpose,
            verifier,
            cookie(req) ? digest(cookie(req)) : null,
            a?.display?.token_hash || null,
          ],
        );
        res.setHeader("Set-Cookie", [
          `hcc_oauth=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${process.env.COOKIE_SECURE === "true" ? "; Secure" : ""}`,
          ...(a?.display?.raw
            ? [sessionCookie(req, a.display.raw, 2592000, "hcc_display")]
            : []),
        ]);
        const args = new URLSearchParams({
          client_id: c.clientId,
          redirect_uri: c.redirect,
          response_type: "code",
          state,
          code_challenge: digestBase64(verifier),
          code_challenge_method: "S256",
          scope:
            provider === "google"
              ? purpose === "login"
                ? "openid email profile"
                : "openid email https://www.googleapis.com/auth/calendar"
              : "offline_access User.Read Calendars.ReadWrite",
          ...(provider === "google"
            ? { access_type: "offline", prompt: "consent" }
            : {}),
        });
        return { url: c.authorize + "?" + args };
      }
      const callback = path.match(
        /^\/api\/oauth\/(google|microsoft)\/callback$/,
      );
      if (callback && method === "GET") {
        const state = url.searchParams.get("state") || "",
          nonce = (req.headers.cookie || "")
            .split(";")
            .map((s) => s.trim())
            .find((s) => s.startsWith("hcc_oauth="))
            ?.slice(10);
        if (!nonce || digest(nonce) !== digest(state))
          error(
            400,
            "OAuth browser verification failed. Start the connection again.",
          );
        const s = (
          await q(
            "DELETE FROM oauth_states WHERE state_hash=$1 AND expires_at>now() AND provider=$2 RETURNING *",
            [digest(state), callback[1]],
          )
        ).rows[0];
        if (!s) error(400, "OAuth request expired. Start again.");
        if (!url.searchParams.get("code"))
          return { redirect: "/#oauth=cancelled" };
        const c = config(s.provider),
          tokens = await remote(c.token, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              grant_type: "authorization_code",
              code: url.searchParams.get("code"),
              client_id: c.clientId,
              client_secret: c.clientSecret,
              redirect_uri: c.redirect,
              code_verifier: s.verifier,
            }),
          });
        if (s.purpose === "login") {
          const identity = await remote(
            "https://openidconnect.googleapis.com/v1/userinfo",
            { headers: { Authorization: "Bearer " + tokens.access_token } },
          );
          if (identity.email_verified !== true)
            error(403, "Google email must be verified.");
          const m = (
            await q(
              "SELECT id FROM members WHERE email=$1 AND disabled_at IS NULL",
              [String(identity.email).toLowerCase()],
            )
          ).rows[0];
          if (!m)
            error(
              403,
              "Join the household with an invitation before using Google sign-in.",
            );
          if (
            s.display_hash &&
            !(
              await q(
                "SELECT 1 FROM sessions WHERE token_hash=$1 AND kind='display' AND expires_at>now()",
                [s.display_hash],
              )
            ).rowCount
          )
            error(403, "The display login expired. Start sign-in again.");
          const raw = token();
          await q(
            `INSERT INTO sessions(token_hash,member_id,kind,expires_at,parent_display_hash,elevated_until) VALUES($1,$2,$3,now()+$4::interval,$5,CASE WHEN $5::text IS NOT NULL THEN now()+interval '5 minutes' ELSE NULL END)`,
            [
              digest(raw),
              m.id,
              s.display_hash ? "pin" : "personal",
              s.display_hash ? "15 minutes" : "7 days",
              s.display_hash,
            ],
          );
          res.setHeader("Set-Cookie", [
            sessionCookie(req, raw, s.display_hash ? 900 : 604800),
            "hcc_oauth=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
          ]);
          return { redirect: "/#oauth=signed-in" };
        }
        const validSession = await q(
          "SELECT s.token_hash FROM sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=$1 AND s.member_id=$2 AND s.expires_at>now() AND m.disabled_at IS NULL",
          [s.session_hash, s.member_id],
        );
        if (!validSession.rowCount)
          error(403, "Your app session expired. Reconnect after signing in.");
        const previous = (
          await q(
            "SELECT secret FROM calendar_connections WHERE member_id=$1 AND provider=$2",
            [s.member_id, s.provider],
          )
        ).rows[0];
        const old = previous ? unseal(previous.secret) : {};
        const secret = {
          ...old,
          ...tokens,
          expires_at: Date.now() + Number(tokens.expires_in || 3600) * 1000,
        };
        const connection = (
          await q(
            "INSERT INTO calendar_connections(id,member_id,provider,secret) VALUES($1,$2,$3,$4) ON CONFLICT(member_id,provider) DO UPDATE SET secret=excluded.secret RETURNING *",
            [randomUUID(), s.member_id, s.provider, seal(secret)],
          )
        ).rows[0];
        await list(connection);
        return { redirect: "/#oauth=connected" };
      }
      if (!a?.member) error(401, "Sign in to manage calendars.");
      const id = a.member.id;
      if (path === "/api/calendars/caldav/connect" && method === "POST") {
        rateLimit("caldav-connect:" + id, 6);
        encryptionKey();
        if (
          typeof b.username !== "string" ||
          !b.username.trim() ||
          b.username.length > 320 ||
          typeof b.password !== "string" ||
          !b.password ||
          b.password.length > 256
        )
          error(400, "Enter your calendar username and app-specific password.");
        const serverUrl = allowedDavUrl(b.serverUrl).href,
          secret = {
            serverUrl,
            username: b.username.trim(),
            password: b.password,
          };
        // Validate credentials and discovery before replacing an existing connection.
        const discovered = await listDav(secret);
        const connection = (
          await q(
            "INSERT INTO calendar_connections(id,member_id,provider,secret) VALUES($1,$2,'caldav',$3) ON CONFLICT(member_id,provider) DO UPDATE SET secret=excluded.secret RETURNING *",
            [randomUUID(), id, seal(secret)],
          )
        ).rows[0];
        for (const cal of discovered)
          await q(
            "INSERT INTO connected_calendars(id,connection_id,member_id,remote_id,name,writable) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(connection_id,remote_id) DO UPDATE SET name=excluded.name,writable=excluded.writable",
            [randomUUID(), connection.id, id, cal.id, cal.name, cal.writable],
          );
        return { ok: true };
      }

      if (path === "/api/calendars" && method === "GET")
        return {
          providers: providerConfig(),
          calendars: (
            await q(
              "SELECT cal.id,cal.name,cal.writable,cal.visibility,cal.household_writes,cal.synced_at,cal.error,c.provider FROM connected_calendars cal JOIN calendar_connections c ON c.id=cal.connection_id WHERE cal.member_id=$1",
              [id],
            )
          ).rows,
        };
      if (path === "/api/calendars/refresh" && method === "POST")
        return refresh(id);
      const change = path.match(/^\/api\/calendars\/([a-f0-9-]{36})$/);
      if (change && method === "PATCH") {
        if (!["private", "household", "busy"].includes(b.visibility))
          error(400, "Choose a valid visibility.");
        await q(
          "UPDATE connected_calendars SET visibility=$1,household_writes=$2 WHERE id=$3 AND member_id=$4",
          [b.visibility, !!b.householdWrites, change[1], id],
        );
        return { ok: true };
      }
      const disconnect = path.match(
        /^\/api\/calendars\/(google|microsoft|caldav)\/disconnect$/,
      );
      if (disconnect && method === "POST") {
        await q(
          "DELETE FROM calendar_connections WHERE member_id=$1 AND provider=$2",
          [id, disconnect[1]],
        );
        return { ok: true };
      }
      error(404, "Calendar endpoint not found.");
    },
  };
}
function digestBase64(value) {
  return Buffer.from(digest(value), "hex").toString("base64url");
}
