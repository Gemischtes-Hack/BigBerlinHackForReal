# User Accounts

## Why

private-access protected the demo with one shared password that nobody could look up, and the local setup could not be signed into at all. Testers need their own accounts and a test environment that works without Vonage.

## What Changes

- Sign-up with e-mail, password and a phone number confirmed by code; open to everyone
- Sign-in with e-mail and password, then a code to the account's phone; the session belongs to the account
- Local test mode (`npm run dev`): no SMS, fixed code, seeded test account, loopback only
- One path scheme `/api/<route>` for dev proxy, preview and hosted pages; the web app sends visitors without a session to sign-in and keeps working offline
- Replaces the shared password (`DEMO_PASSWORD_HASH`) from private-access

## Impact

Lane C. Delivery target Demo. Builds on private-access (Vonage second factor, session cookie, route guard). Next step for community-routes: read the viewer from the session instead of stub headers.
