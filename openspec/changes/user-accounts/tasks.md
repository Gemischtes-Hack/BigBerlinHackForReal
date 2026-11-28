## 1. Delivery

- [x] 1.1 Implement account store, sign-up with phone confirmation and account-bound sign-in.
- [x] 1.2 Add the local test mode, root `npm run dev` and the shared `/api/<route>` scheme.
- [x] 1.3 Redirect the web app to sign-in only on 401 and keep it open offline.

## 2. Handoff

- [x] 2.1 Acceptance check: `npm run dev`, open http://localhost:5173, create an account with any phone number and code 000000, sign out at /api/auth/logout, sign in as test@wander.local / wander-test with code 000000.
- [ ] 2.2 Hosted demo: set SESSION_SECRET and the Vonage key/secret, sign up with a real phone and record the result in the PR.
- [ ] 2.3 Handoff to community-routes: replace the stub headers in `apps/api/src/community/identity.ts` with the session's account.
