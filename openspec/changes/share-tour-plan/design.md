# Design

## Plan snapshot

`sharedPlan(tour, { alarmAfterMin })` in `@wander/share` freezes what a contact needs. An account tour is rebuilt with fresh evidence every time it opens, so a link always shows what was shared.

- title, time zone and the synthetic flag
- per stage: from, to, distance, ascent, descent, departure and arrival
- start and end with coordinates
- planned start and latest expected arrival, taken from the last stage
- the check-in deadline: arrival plus 1, 2 or 3 hours, 2 h by default
- a line simplified to at most 200 points for a sketch
- emergency numbers: 112 always, plus Rega 1414 for `Europe/Zurich` and the Alpine emergency line 140 for `Europe/Vienna`

Owner, e-mail, phone and profile are never part of the snapshot.

## Link

- The link is `/api/share/<token>`. The token is 24 random bytes in base64url, and the server stores only its SHA-256 hash.
- The link expires 24 h after the check-in deadline, at least 1 h and at most 14 days from now.
- The page is rendered on the server with the auth page style. It works without an account or JavaScript, and `?format=json` returns the snapshot.
- Auth and beta access allow `GET` on exactly this pattern.
- A revoked or expired link shows a neutral „nicht mehr verfügbar“ page.
- The QR code is drawn in the browser from the link (`qrcode-generator`, SVG).

## SMS

- `SmsSender` has two implementations.
  - **Test mode** (default) logs a masked number and the text and returns `status: "dry-run"`.
  - **Live** (`SHARE_SMS_MODE=live` with the Vonage key and secret) posts to the Vonage Messages API (`POST https://api.nexmo.com/v1/messages`, Basic auth, `channel: "sms"`, sender `VONAGE_SMS_FROM` or „Wander“).
- Texts are composed in `@wander/share` and limited to GSM-7 characters, for example „→“ becomes „-“, so each segment holds 160 characters. The preview shows the segment count.
- Start message: „Wander-Tourplan von {Name}: {Titel}, {Start} - {Ziel}, {n} Etappen, {km} km. Start {Tag} {HH:MM}, Ankunft spätestens {HH:MM}. Ohne Meldung bis {HH:MM}: Notruf 112 oder Rega 1414 anrufen. Plan: {Link}“
- Arrival message: „Wander: {Name} ist angekommen ({Titel}, {HH:MM}). Die Meldefrist entfällt.“
- Each share keeps a log of its messages: kind, masked number, text, mode, status and time. The owner sees it. Sending is limited to 6 SMS per account and hour, test mode included.

## Contact and consent

`emergencyContact` is stored in the profile document:

- name
- E.164 number
- the hiker's name for the message
- consent text and time

`PUT /profile/contact` accepts it only with consent and `DELETE` removes it. The share dialog offers the SMS only when a contact exists. The number is shown masked.

## Check-in

- `POST /tours/:id/share/checkin` stores the arrival time, sends the arrival message when a start SMS was sent, and keeps the link readable until it expires.
- **Unterwegs** shows the active plan with **Bin angekommen** when online.
- Offline, the check-in needs a connection. The screen says so, and calling the contact remains the fallback.
