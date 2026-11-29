## 1. Delivery

- [x] 1.1 Web: all views, notices and formats in English (`en-GB`, 24 h), `lang="en"`, manifest and titles.
- [x] 1.2 API and shared packages: auth pages, errors, share page and SMS, planner output language, briefing text and voice in English.
- [x] 1.3 Companion: answer templates, chips, heads-up banners and emergency texts in English; German input still understood.
- [x] 1.4 Dark theme by default before first paint (`data-theme="dark"`, `color-scheme: dark`, dark manifest), with Light and System still selectable.

## 2. Handoff

- [x] 2.1 `npm run check`, `npm run spec:check`, Kesch scenario suite and emergency recall unchanged; WebKit screenshots at 375×667, 390×844 and desktop without overflowing buttons, chips or pills. Done on 29.11.: all checks green, emergency recall 107/107 with 11/1205 false alarms as before; every view checked dark at the three sizes.
- [ ] 2.2 The Zermatt sample fixture still carries German source notes and kit labels; translating it needs the recorded briefing replies re-recorded.
