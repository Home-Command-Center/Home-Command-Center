import { createDAVClient } from "tsdav";
import ICAL from "ical.js";

export function allowedDavUrl(value) {
  const url = new URL(value);
  const allowed = (process.env.CALDAV_ALLOWED_HOSTS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const known =
    url.hostname === "caldav.icloud.com" ||
    /^p\d+-caldav\.icloud\.com$/.test(url.hostname) ||
    url.hostname === "caldav.calendar.yahoo.com";
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (!known && !allowed.includes(url.hostname.toLowerCase()))
  )
    throw new Error(
      "CalDAV server is not allowed. Use iCloud, Yahoo, or a server hostname configured by your administrator.",
    );
  return url;
}

export function davTransport(transport = globalThis.fetch) {
  return async (input, options = {}) => {
    let url = allowedDavUrl(
      typeof input === "string" ? input : input.url || String(input),
    );
    for (let redirects = 0; redirects < 5; redirects++) {
      const response = await transport(url.href, {
        ...options,
        redirect: "manual",
        signal: AbortSignal.timeout(20000),
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location)
          throw new Error("CalDAV redirect is missing its destination.");
        const next = allowedDavUrl(new URL(location, url).href);
        const apple = (h) =>
          h === "caldav.icloud.com" || /^p\d+-caldav\.icloud\.com$/.test(h);
        if (
          next.hostname !== url.hostname &&
          !(apple(next.hostname) && apple(url.hostname))
        )
          throw new Error(
            "CalDAV redirected to a different server. Configure its canonical URL before connecting.",
          );
        url = next;
        continue;
      }
      const chunks = [];
      let length = 0;
      if (response.body) {
        for await (const chunk of response.body) {
          length += chunk.length;
          if (length > 8 * 1024 * 1024)
            throw new Error("CalDAV response exceeded the 8 MB limit.");
          chunks.push(chunk);
        }
      }
      const bytes = Buffer.concat(chunks);
      if (/<!DOCTYPE|<!ENTITY/i.test(bytes.toString("utf8")))
        throw new Error("Unsupported XML declaration in CalDAV response.");
      return new Response(
        [204, 205, 304].includes(response.status) ? null : bytes,
        { status: response.status, headers: response.headers },
      );
    }
    throw new Error("Too many CalDAV redirects.");
  };
}
async function client(secret) {
  allowedDavUrl(secret.serverUrl);
  return createDAVClient({
    serverUrl: secret.serverUrl,
    credentials: { username: secret.username, password: secret.password },
    authMethod: "Basic",
    defaultAccountType: "caldav",
    fetch: davTransport(),
  });
}
export function canWriteDav(privileges) {
  const keys = [];
  function visit(value) {
    if (value && typeof value === "object")
      for (const [key, child] of Object.entries(value)) {
        keys.push(key.replace(/^.*:/, "").toLowerCase());
        visit(child);
      }
  }
  visit(privileges);
  return (
    keys.includes("all") ||
    keys.includes("write") ||
    (keys.includes("writecontent") && keys.includes("bind"))
  );
}
export async function listDav(secret, makeClient = client) {
  const c = await makeClient(secret);
  const calendars = await c.fetchCalendars({
    props: { "d:displayname": {}, "d:current-user-privilege-set": {} },
    projectedProps: { currentUserPrivilegeSet: true },
  });
  return calendars.map((cal) => ({
    id: allowedDavUrl(cal.url).href,
    name: typeof cal.displayName === "string" ? cal.displayName : "Calendar",
    writable: canWriteDav(cal.projectedProps?.currentUserPrivilegeSet),
  }));
}
export function parseDavObjects(objects) {
  const events = [];
  for (const object of objects) {
    if (typeof object.data !== "string" || object.data.length > 1024 * 1024)
      throw new Error("Invalid or oversized iCalendar object.");
    const root = new ICAL.Component(ICAL.parse(object.data));
    for (const tz of root.getAllSubcomponents("vtimezone")) {
      const id = tz.getFirstPropertyValue("tzid");
      if (id)
        ICAL.TimezoneService.register(
          id,
          new ICAL.Timezone({ component: tz, tzid: id }),
        );
    }
    for (const component of root.getAllSubcomponents("vevent")) {
      if (component.getFirstPropertyValue("status") === "CANCELLED") continue;
      const event = new ICAL.Event(component);
      if (!event.startDate) continue;
      if (event.isRecurring() && !event.isRecurrenceException())
        throw new Error(
          "This CalDAV server did not expand recurring events. Refresh requires a server supporting calendar-query expansion.",
        );
      events.push({
        remoteId:
          object.url +
          "#" +
          (component.getFirstPropertyValue("recurrence-id")?.toString() ||
            event.uid),
        series: component.getFirstPropertyValue("recurrence-id")
          ? object.url + "#" + event.uid
          : undefined,
        emails: component
          .getAllProperties("attendee")
          .filter((p) => p.getParameter("partstat") !== "DECLINED")
          .map((p) => String(p.getFirstValue()))
          .filter((v) => /^mailto:/i.test(v))
          .map((v) => v.slice(7).toLowerCase()),
        title: event.summary || "Untitled event",
        allDay: event.startDate.isDate,
        date: event.startDate.isDate ? event.startDate.toString() : undefined,
        body: event.description || "",
        start: event.startDate.toJSDate().toISOString(),
        end: event.endDate.toJSDate().toISOString(),
        location: event.location || "",
      });
    }
  }
  return events;
}
export async function readDav(
  secret,
  calendarUrl,
  from,
  until,
  makeClient = client,
) {
  const c = await makeClient(secret);
  allowedDavUrl(calendarUrl);
  const objects = await c.fetchCalendarObjects({
    calendar: { url: calendarUrl },
    timeRange: { start: from, end: until },
    expand: true,
    useMultiGet: false,
  });
  return parseDavObjects(objects);
}
export function davEvent(resource) {
  const root = new ICAL.Component(["vcalendar", [], []]);
  root.updatePropertyWithValue("version", "2.0");
  root.updatePropertyWithValue("prodid", "-//Home Command Center//EN");
  const component = new ICAL.Component("vevent");
  const event = new ICAL.Event(component);
  event.uid = resource.id;
  event.summary = resource.data.title;
  event.description = resource.data.body || "";
  event.location = resource.data.location || "";
  const { allDay, start, end } = resource.data;
  if (allDay) {
    event.startDate = ICAL.Time.fromDateString(start.slice(0, 10));
    event.endDate = ICAL.Time.fromDateString(end.slice(0, 10));
  } else {
    event.startDate = ICAL.Time.fromJSDate(new Date(start), true);
    event.endDate = ICAL.Time.fromJSDate(
      new Date(end || Date.parse(start) + 3600000),
      true,
    );
  }
  component.updatePropertyWithValue(
    "dtstamp",
    ICAL.Time.fromJSDate(new Date(), true),
  );
  component.updatePropertyWithValue("sequence", resource.version);
  root.addSubcomponent(component);
  return root.toString();
}
export async function writeDav(
  secret,
  calendarUrl,
  resource,
  existingId,
  etag,
  makeClient = client,
) {
  allowedDavUrl(calendarUrl);
  const c = await makeClient(secret),
    data = davEvent(resource),
    url = allowedDavUrl(
      existingId ||
        new URL(
          resource.id + ".ics",
          calendarUrl.endsWith("/") ? calendarUrl : calendarUrl + "/",
        ).href,
    ).href;
  let response;
  if (existingId) {
    response = await c.updateCalendarObject({
      calendarObject: { url, data, etag },
    });
  } else
    response = await c.createCalendarObject({
      calendar: { url: calendarUrl },
      filename: resource.id + ".ics",
      iCalString: data,
    });
  if (!existingId && response.status === 412) {
    const objects = await c.fetchCalendarObjects({
      calendar: { url: calendarUrl },
      objectUrls: [url],
    });
    const object = objects.find((o) => o.url === url);
    if (object) {
      const read = (ics) =>
          new ICAL.Event(
            new ICAL.Component(ICAL.parse(ics)).getFirstSubcomponent("vevent"),
          ),
        event = read(object.data),
        expected = read(data),
        same = (a, b) =>
          a.isDate === b.isDate && +a.toJSDate() === +b.toJSDate();
      if (
        event.uid === resource.id &&
        event.summary === resource.data.title &&
        (event.description || "") === (resource.data.body || "") &&
        (event.location || "") === (resource.data.location || "") &&
        same(event.startDate, expected.startDate) &&
        same(event.endDate, expected.endDate)
      )
        return { id: url, etag: object.etag };
    }
  }
  if (!response.ok)
    throw new Error(
      response.status === 412
        ? "The external event changed. Refresh before retrying."
        : `CalDAV write failed (${response.status}).`,
    );
  return { id: url, etag: response.headers.get("etag") };
}
export async function deleteDav(secret, url, etag) {
  allowedDavUrl(url);
  const c = await client(secret),
    response = await c.deleteCalendarObject({ calendarObject: { url, etag } });
  if (!response.ok && response.status !== 404)
    throw new Error(`CalDAV cancellation failed (${response.status}).`);
}
