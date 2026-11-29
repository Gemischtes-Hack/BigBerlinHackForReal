# Partner integration: status, late-return alert, online assist

## Why

Wander uses seven partner technologies, but a visitor cannot see which of them are live. Vonage only sends SMS when a shared plan is created, so it stays invisible while the demo runs in test mode. The companion answers "outside my scope" for questions the stored tour and the rules cannot place, even when a connection is available.

## What changes

- Add `GET /api/partners/status`. It is public, checks every partner server-side with the cheapest call available (model bucket range read, Gradium empty request, Gemini model metadata, one Google Weather hour, Cloud Run metadata and a database query, the Tavily usage endpoint, the Vonage balance lookup) and keeps each result for 60 s, or 10 min for the weather call. The answer never contains a key, a number or a provider message body.
- Show the result in Diagnose and as a compact "Powered by" row.
- Add a late-return alert per saved tour: "If I'm not back by <time>, text <contact>". The API stores one row per alert and checks for due alerts on a 30 s timer. It sends through Vonage when `SHARE_SMS_MODE=live` and both keys are set. Otherwise it logs a dry run and the UI says "Test mode: no SMS sent". "I'm back" cancels a waiting alert or sends the all-clear. The number is deleted on cancel, after a failed send and 12 h after the alert fired. Limits: 6 alerts per account and hour, 3 waiting at the same time.
- Add `POST /api/companion/ask-online`. When online and the companion answers "outside" or "not understood", the hiker may ask Gemini with the stored tour (geometry removed) as context. The answer is labelled "Online answer · Gemini". Emergencies never go online. Sentences that call anything safe are removed.
- Label the briefing voice (Gradium) and the Google Weather API row.

## Impact

API and web lanes. New table `wander_return_alerts`, created by its store. No contract schema change. Coordinates with guest mode (#74, limits) and the companion layout (#76).
