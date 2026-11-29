# English UI

## Why

The demo, the jury and the video are in English, but every screen, notice and generated text in Wander is German. A juror cannot follow a plan, a hazard or a companion answer they cannot read.

## What Changes

- Every user-facing string in the web app is English: navigation (**Plan**, **Map**, **My tours**, **On the trail**), dialogs, toasts, errors, empty states, aria-labels, offline notices, the SOS and 112 screen, sharing, briefing and weather and hazard labels.
- Numbers, dates and times use `en-GB` formatting with a 24-hour clock.
- The API answers in English: auth pages, user-facing errors, the share page and SMS, the planning prompt's output language and the briefing text and voice.
- The field companion answers in English. German questions are still understood: rule matching, emergency detection and the on-device model prompt are unchanged; only output text changed.
- The hosted wrapper's demo login hint and rate-limit page are English.
- The app opens dark on every device, phone and laptop alike, before the first paint. **Appearance** still offers Light and System, and the choice is remembered. Sign-in and share pages are dark too.

## Impact

Text and default theme only. No contract, schema or storage change. Tests that asserted German output now assert the English text with the same facts.
