import { migrate } from "./migrations.mjs";
import { initializeSetup } from "./setup.mjs";
export { migrate, initializeSetup };
export function client(api, { ip = "127.0.0.1" } = {}) {
  const cookies = new Map();
  const call = async (path, method = "GET", body = {}) => {
    const headers = {};
    call.lastHeaders = headers;
    try {
      return await api(
        {
          method,
          url: "/api" + path,
          headers: {
            cookie: [...cookies].map(([k, v]) => k + "=" + v).join(";"),
          },
          socket: { remoteAddress: ip },
        },
        {
          setHeader: (key, value) => {
            headers[key] = value;
          },
        },
        // Like the HTTP server, routes see the path without its query.
        "/api" + path.split("?")[0],
        body,
      );
    } finally {
      for (const value of [headers["Set-Cookie"] || []].flat()) {
        const [name, ...parts] = value.split(";")[0].split("="),
          raw = parts.join("=");
        if (raw) cookies.set(name, raw);
        else cookies.delete(name);
      }
    }
  };
  call.cookies = cookies;
  return call;
}
