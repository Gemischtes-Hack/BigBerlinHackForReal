# Map workspace

![Map-first reference with desktop inspector and mobile bottom sheet](map-reference.png)

The map reference shows Zermatt → Schwarzsee, a compact inspector for distance, ascent and walking time, and an elevation profile. Selecting an interval should identify the same place on all three surfaces.

The [proposed planner and field flow](../openspec/changes/tour-planning-reliability/design.md#maps-and-field-experience) opens the app on **Planen**. The map inspector summarizes coverage and planned departure with details and editing on demand. On a download, **Unterwegs** leads with the standard map and current position, alongside the question control. Keep both controls reachable by keyboard and touch.

On desktop, align the tour header and stage inspector on the left. The tour header can grow wider within the available space. Expose the full text of abbreviated headings on hover. Group map tools in one row at the upper right and align the elevation profile with that edge. Fit the route into the map area beside the inspector. On mobile, keep the title and local departure visible when tour actions are collapsed. Align layer, terrain, location and route recentering controls below this header. Use one tap, drag and keyboard grip for the bottom sheet’s collapsed, metrics and detail positions. Keep the current selection when resizing and leave room for attribution and device safe areas.

| Semantic role | Light | Dark |
|---|---|---|
| Land | #E8EBDE | #202B27 |
| Contour | #AFBEA6 | #506457 |
| Inspector | #FAFBF6 | #17221E |
| Primary text | #17231E | #EEF4EC |
| Secondary text | #505E55 | #B6C6BA |
| Route | #1C6C50 | #77D7AE |
| Caution | #925300 | #FFC166 |
| Hazard | #BD3033 | #FF8181 |

Use a light or dark casing under the route on imagery. Pair each hazard color with an icon, text and an interval on the profile. Offer opaque panels when blur reduces legibility. Initialize from system appearance, allow override, and test both themes over snow, forest and aerial tiles. Check text contrast, keyboard focus, touch targets, reduced motion, sheet controls and screen-reader access to the ordered hazard list.
