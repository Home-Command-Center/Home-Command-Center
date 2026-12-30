# HTTPS on a home server

Use one stable HTTPS origin on every device. Plain LAN HTTP can display shared
content, but a phone's vault, service worker and notifications require a secure
context. Opening index.html as a file is unsupported. HTTPS does not make the app
a stable release; the real-device and security-review gates remain open.

## Caddy with Compose

Prerequisites: Docker Compose supporting the `!reset` override tag, a hostname
under your control pointing at the server, and a working certificate strategy.
The default configuration uses public certificate issuance with ports 80/443
reachable by the issuer. Keep the household private with suitable network access
controls; an alternative is a private VPN or DNS-based certificate provisioning.
The example Caddy image does not include third-party DNS provider modules.

Add `APP_DOMAIN=home.example.com` to your protected `.env`, then run:

```sh
docker compose -f compose.yaml -f compose.https.yaml config --quiet
docker compose -f compose.yaml -f compose.https.yaml up --build -d
```

The override removes the app's published HTTP port, sets `APP_ORIGIN`/`PUBLIC_URL`
to `https://home.example.com`, enables Secure cookies and adds the Caddy proxy.
PostgreSQL has no host port. Use the same two Compose files for subsequent
operations so you do not inadvertently restore the plain HTTP port.

For a private CA instead, add `tls internal` inside the Caddyfile site block and
install that CA's public root certificate as trusted on **each** client. Merely
bypassing a browser certificate warning is not an acceptance test. Keep the CA
private key on the server, not on client devices or in Git. Use a publicly trusted
certificate or Tailscale when managing a private CA on phones is inconvenient.

See [Caddy's reverse proxy guide](https://caddyserver.com/docs/quick-starts/reverse-proxy).

## Existing Traefik

Use `deploy/traefik/dynamic.yaml` as a file-provider snippet and replace the
hostname. Configure the existing Traefik `websecure` entrypoint on 443 and its
`letsencrypt` ACME resolver using an appropriate HTTP/DNS challenge and persistent,
protected certificate storage. Attach Traefik and the app to the same private
Docker network so `http://app:8080` resolves. Do not enable a public Docker socket.

Remove app host ports, keep PostgreSQL private, and set these app environment
values before recreating the app:

```dotenv
COOKIE_SECURE=true
APP_ORIGIN=https://home.example.com
PUBLIC_URL=https://home.example.com
```

The snippet retains the original Host header. Terminate HTTPS at Traefik and use
HTTP only on the private proxy-to-app network. Configure HTTP-to-HTTPS redirection
in Traefik. Do not add broad CORS exceptions or disable origin validation.
See [Traefik's certificate resolver documentation](https://doc.traefik.io/traefik/https/acme/).
This is an integration example, not a claim of a tested Traefik deployment.

## Tailscale Serve (private family access)

Install and authorize Tailscale on the server and participating devices. Enable
the tailnet's HTTPS capability and restrict access to the intended family users
through tailnet policy. Bind the app's host port to loopback in a local Compose
override, for example `ports: !override ["127.0.0.1:8080:8080"]`; check your Compose
version supports that tag. Do not publish PostgreSQL.

Run `tailscale serve --bg http://127.0.0.1:8080` on the server. Use the exact HTTPS
hostname that it reports for `APP_ORIGIN` and `PUBLIC_URL`, set
`COOKIE_SECURE=true`, and recreate the app. Open that HTTPS address on each family
device with Tailscale connected. Use `tailscale serve status` to inspect it and
`tailscale serve reset` to remove that server's Serve configuration when finished.
Do not enable Funnel: it exposes a service beyond the tailnet.
See [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve).
This requires the operator's account; it has not been configured automatically.

## Validate and troubleshoot

1. Open the exact HTTPS address without certificate warnings. Confirm
   `window.isSecureContext` and `crypto.subtle` are available in browser developer
   tools. Check `/api/health` returns 200 and PostgreSQL has no published port.
2. Sign in, reload and check the session persists. Session cookies should have
   Secure, HttpOnly and SameSite=Strict; API responses should have `no-store`.
3. Confirm the proxy passes the original Host header. A 403 origin error usually
   means `APP_ORIGIN` differs in hostname, scheme or port. Set the explicit public
   origin rather than trusting arbitrary forwarded headers.
4. If sign-in returns to the login page, check you are using HTTPS when Secure
   cookies are enabled. Cookies are hostname-bound; changing from a LAN IP to a
   DNS name requires signing in at the new address.
5. On phones, localhost means the phone itself. Use the server's DNS/VPN address.
   Check DNS, Wi-Fi/VPN reachability and firewalls before changing app permissions.
6. An old cached shell can survive an upgrade. Reload online and let the worker
   update; if necessary remove only this app origin's service worker/cache, after
   syncing/exporting pending drafts. Never clear an entire browser profile.
7. For OAuth, register callback URLs using the same `PUBLIC_URL`; see
   [CALENDARS.md](CALENDARS.md). Do not use production credentials in test fixtures.

Also check sign-in, installing the app and offline reload on a real phone.
Local certificate/proxy checks do not replace those tests.
