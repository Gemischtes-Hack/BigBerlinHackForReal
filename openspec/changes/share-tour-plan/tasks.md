## 1. Delivery

- [ ] 1.1 `@wander/share`: plan snapshot, deadline, emergency numbers by zone, GSM-7 SMS texts with tests.
- [ ] 1.2 API: share store and table, `POST/GET/DELETE /tours/:id/share`, check-in, public `/share/:token` page and JSON, profile contact with consent, SMS sender (test mode and Vonage), rate limit; tests mock Vonage.
- [ ] 1.3 Web: **Teilen** dialog (link, QR, copy, SMS preview, **Bin angekommen**, **Teilen beenden**), **Notfallkontakt** in the profile, check-in in **Unterwegs**.

## 2. Handoff

- [ ] 2.1 Acceptance check: `npm run check`, `npm run spec:check`, WebKit 390×844 in test mode: save the contact with consent, share a saved tour, open the link signed out, check in, see the arrival on the shared page and the follow-up text.
- [ ] 2.2 Before live SMS: confirm the Vonage sender ID for CH/DE/AT, set `SHARE_SMS_MODE=live` on the hosted API only, and send one message to a team phone.
