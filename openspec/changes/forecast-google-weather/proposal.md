# Google Weather as a separate forecast model

## Why

The start check compares Open-Meteo ensembles per model. The Google Maps Platform Weather API adds an hourly forecast for every waypoint, up to 240 hours ahead and refreshed hourly. It is useful as an independent comparison and is available with a billed Google Cloud key.

## What changes

- Add a server-side Google Weather adapter to `apps/api`. It runs only when `GOOGLE_WEATHER_API_KEY` is set. Each waypoint request is cached for 30 minutes, at most two requests run at a time, and a daily page budget (`GOOGLE_WEATHER_DAILY_LIMIT`, default 400) caps cost.
- Treat Google as one deterministic forecast with its own evidence, `ev-google-weather`. It may raise weather findings and adds one stage sample. It never counts toward an ensemble share and never makes a start suggestion by itself.
- Show its row in **Modelle, Lücken und Quelle**. The row names the source and retrieval time.
- Include its evidence, findings and samples in a saved tour. Offline views stop showing its values one hour after retrieval, because the Maps Platform terms allow hourly forecasts to be cached for one hour.

## Impact

Lane B (forecast) and the offline lane, which handles snapshot display. Dependencies: `forecast-assessment`. No contract schema change. Cost is the Weather API usage SKU: 10,000 free calls per month, then USD 0.15 per 1,000.
