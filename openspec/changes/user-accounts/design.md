# Design

Accounts live in the API; the browser only ever holds the HttpOnly session cookie. The Vonage second factor, challenge cookie, limits and route guard from private-access stay as they are.

## Decisions

- **Store:** `apps/api/data/users.json` (`USER_STORE_PATH`), one JSON file rewritten atomically with mode 0600, gitignored. Fields: id, e-mail (lower-case), scrypt password hash, phone (international digits), createdAt. One process, like the community store.
- **Sign-up:** `POST /api/auth/register` validates e-mail, a password of at least 10 characters and the phone number, rejects a taken e-mail with 409, then starts a Vonage challenge for that phone. The account is created only when the code is confirmed; the visitor is then signed in.
- **Sign-in:** `POST /api/auth/login` with e-mail and password. Unknown e-mail and wrong password get the same answer and the same scrypt cost. 5 failures per IP in 15 minutes lock the form. A failure never sends an SMS. The code goes to the account's stored phone, shown masked.
- **SMS cost:** sign-up is open, so at most 5 code requests per IP in 15 minutes.
- **Session:** `<id>.<userId>.<expiry>.<hmac>`, 30 minutes. A session whose account no longer exists is invalid. `GET /api/auth/session` returns the account's id and e-mail.
- **Test mode:** `WANDER_DEV=1` (set by the root `npm run dev`) swaps Vonage for a verifier that accepts `000000` and prints the code to the API log, seeds `test@wander.local` / `wander-test`, uses `data/users.dev.json` and a random session secret, and shows a banner on every account page. The server refuses test mode unless it listens on loopback.
- **Paths:** the API strips a leading `/api` from every route except `/api/auth/*`, so the web app's `/api/<route>` calls work through the Vite proxy, `vite preview` and the hosted server alike.
- **Web gate:** on start the app asks `/api/auth/session`; only a 401 redirects to sign-in. Network errors and server errors keep the app open, so saved tours open offline.
- **Startup:** without test mode the server requires `SESSION_SECRET`, `VONAGE_API_KEY` and `VONAGE_API_SECRET`.

## Limits

No password reset, e-mail confirmation or account deletion yet. Challenges, revocations and rate limits stay in memory.
