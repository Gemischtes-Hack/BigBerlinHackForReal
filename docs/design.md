# Map workspace

![Map-first reference with desktop inspector and mobile bottom sheet](map-reference.png)

Open on the topographic map. In the reference, Zermatt → Schwarzsee anchors the header, a compact inspector holds distance, ascent and walking time, and a horizontal elevation profile follows the route. Selecting an interval should identify the same place on all three surfaces. The planning prompt belongs in a compact input that opens editable fields.

On desktop, float the inspector at the left and layer controls at the top right. On mobile, use a draggable sheet with collapsed, metrics and detail positions. Offer buttons for the same transitions, keep current selection when resizing and leave room for attribution and device safe areas.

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
