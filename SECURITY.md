# Security

Wander plans mountain tours online and keeps working on the trail without a network. This page is the short threat model and how to report a problem. Hosting details (Secret Manager, service accounts, deploy scans) are in [deploy/gcp/SECURITY.md](deploy/gcp/SECURITY.md); the jury summary with all rate limits is [docs/submission/security.md](docs/submission/security.md).

## Reporting a vulnerability

Please do not open a public issue. Use **Security → Advisories → Report a vulnerability** in this repository (private vulnerability reporting), or tell a maintainer directly. Include the affected URL or file, steps to reproduce and what an attacker gains. We confirm receipt within two working days, fix critical and high findings first and credit you in the fix unless you prefer otherwise.

Supported: the `main` branch and the hosted demo built from it.

## What we protect and how

| Risk | Measure |
|---|---|
| Provider keys leak (Gemini, Gradium, Tavily, Vonage, Google Weather) | Keys exist only in Google Secret Manager and are mounted at runtime for a service account without project roles. All provider calls run in `apps/api`; keys travel in request headers, never in URLs or logs. |
| Credentials in the page | The browser calls only same-origin `/api/*`. The build sets no secret `VITE_*` variables, and the deploy stops if the bundle or the live site contains a key pattern or a known key value. The only browser key is the optional MapTiler key, restricted to our origins. |
| Someone with the URL burns partner credits | Per-IP and per-instance rate limits on planning, voice, supplies, sign-in and community writes, request body limits and a fixed maximum instance count. In the public guest mode each visitor gets a capped guest session, so paid routes always count against a limit. |
| Account takeover | Passwords hashed with scrypt, SMS code check with attempt limits, session cookie `HttpOnly`, `SameSite=Strict`, `Secure` outside localhost, signed and time-limited. |
| Database exposure | Cloud Run reaches Cloud SQL through the Cloud SQL connector (Unix socket under `/cloudsql/`), not over an open database port. The connection string is a secret. |
| Clickjacking, content sniffing, injected scripts | Every response carries HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy` (microphone and location for our origin only, no camera) and a Content-Security-Policy (`apps/api/src/security-headers.ts`) that allows scripts only from our origin, plus WebAssembly for the on-device models. |
| Personal data on the trail | Downloaded tours, maps, the companion model and voice models stay in the browser's storage on the device. Offline questions are answered on the device; position is used locally and never uploaded. Share links hold a snapshot without name, e-mail or phone and expire. |
| Emergency guidance fails | Emergency detection and the emergency answer are fixed rules on the device (`packages/offline/src/companion`). They do not depend on the network, the API or the language model, so it answers even when all of them are unavailable. |
| Vulnerable dependencies | Exact versions in `package-lock.json`, `npm audit` before each release, and the repository is scanned by Aikido. |

## Known limits

- `style-src` allows `'unsafe-inline'`: the theme tokens are an inline `<style>` and React sets style attributes. Scripts stay restricted to our origin.
- zod (schema validation) probes once whether `new Function` is allowed. The CSP blocks it, zod catches the error and validates without code generation; the browser console shows one `script-src` report for it.
- Rate limit counters live per instance and reset on restart; the instance cap bounds the total.

## Scanner findings we accept

- `GAESA` cookie without `Secure`/`HttpOnly`: set by Google's front end for Cloud Run session affinity, not by our code. It carries no session or personal data; our own cookies are `HttpOnly`, `SameSite=Strict` and `Secure`.
- Aikido "open redirect" in `apps/api/src/auth/beta.ts`: `next` passes through `destination()`, which accepts only a same-origin path (leading `/`, no `//`, no backslash or control characters) and rebuilds it from `pathname + search + hash` on a fixed base. An external URL always becomes `/`.
- Aikido "file inclusion via reading file" in `apps/api/src/auth/users.ts` and `apps/api/src/persistence/tours.ts`: the JSON stores read a path set by the server (`apps/api/data/…` or an env variable), never a path from a request. Hosted accounts and tours live in PostgreSQL.
- Aikido "document write can lead to XSS" in the streaming routes (planning, supplies, briefing, voice): they write NDJSON or raw audio with an explicit non-HTML content type, and every response, streamed ones included, carries `X-Content-Type-Options: nosniff` and the CSP.
- gitleaks `generic-api-key` in `apps/web/src/tour/planned.ts`: localStorage key names (`wander.planned-…`), not credentials.
