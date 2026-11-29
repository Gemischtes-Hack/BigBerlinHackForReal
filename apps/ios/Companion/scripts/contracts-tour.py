#!/usr/bin/env python3
"""Turns a tour in the team's tour contract (packages/contracts: stages, metres,
UTC times) into the stored-tour format the app reads ("wander.tour" v1, points
along the whole route). English texts, since the voice demo speaks English.

  scripts/contracts-tour.py tour.json [extras.json] > out.json

extras.json: more food stops, places and exits in the same shape (for example
the OSM places the web preview fetched for the example). Without arguments it
reads the Zermatt example from packages/contracts in this repository.
"""
import json
import math
import re
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

from pathlib import Path

EXAMPLE = Path(__file__).resolve().parents[4] / "packages/contracts/fixtures/zermatt-schwarzsee/tour.json"

# the contract's hiker texts are German
EN = {
    "Vereisung im Schatten": "Ice in the shade",
    "Schattige Passage. Nach Nachtfrost bis etwa 10:00 Uhr glatt.": "Shady passage, slippery until about 10:00 after a night frost.",
    "Ausgesetzte Passage": "Exposed passage",
    "Schmaler Pfad über steilem Gelände. Trittsicherheit erforderlich.": "Narrow path above steep ground. Sure footing needed.",
    "Brunnen Furi (Beispiel)": "Fountain at Furi (example)",
    "Berggasthaus Schwarzsee (Beispiel)": "Mountain inn Schwarzsee (example)",
    "Beispielmodell A": "Example model A",
    "Beispielmodell B": "Example model B",
    "Wander Beispieldaten": "Wander example data",
    "OpenStreetMap (Overpass API)": "OpenStreetMap",
    "Trinkwasser (OSM)": "Drinking water",
    "Trinkwasser": "Drinking water",
    "Unterstand": "Shelter",
    "Brunnen": "Fountain",
    "Quelle": "Spring",
    "Toilette": "Toilet",
    # Kesch-Trek
    "Gelände steiler als 30°": "Slopes steeper than 30°",
    "Gelände steiler als 35°": "Slopes steeper than 35°",
    "Triebschnee, Lawinengefahr erheblich (Stufe 3) über 2400 m": "Wind slab, avalanche danger considerable (level 3) above 2400 m",
    "Anspruchsvoller Bergweg (T3)": "Demanding mountain trail (T3)",
    "OSM sac_scale=demanding_mountain_hiking (T3) auf 3850 m. Trittsicherheit nötig; im Winter schwieriger.":
        "OSM grades it T3 (demanding mountain hiking). Sure footing needed; harder in winter.",
    "SLF-Bulletin vom 28.11.2026 17:00 für Sur Tasna, Davos, Zuoz, Albulatal: Triebschnee über 2400 m an N-, NO-, O- und NW-Hängen störanfällig. Gilt bis 29.11.2026 17:00; die App lädt das aktuelle Bulletin.":
        "SLF bulletin of 28 Nov 2026, 17:00 (Sur Tasna, Davos, Zuoz, Albulatal): wind slab above 2400 m on N, NE, E and NW slopes, easily triggered. Valid until 29 Nov 2026, 17:00.",
    "Laut Fahrplan (transport.opendata.ch) am 29.11. und 01.12.2026 keine Abfahrt; die Linie verkehrt vermutlich nur im Sommer.":
        "No departures on 29 Nov or 1 Dec 2026 in the timetable; the line probably runs in summer only.",
    "Sommersaison beendet (Website, News 25.10.2026). Wieder bewartet 27.12.2026–02.01.2027 und 13.02.–18.04.2027. Winterraum laut Website offen, Platz über das Reservationstool reservieren.":
        "Closed: summer season over (website, 25 Oct 2026). Staffed again 27 Dec–2 Jan and 13 Feb–18 Apr. Winter room open, book a place online.",
    "Öffnungszeiten laut OSM: Th-Mo 09:00-17:00. Saison unbekannt.": "Opening hours in OSM: Thu–Mon 09:00–17:00. Season unknown.",
    "Unbewartete Schutzhütte. Öffnungsstatus unbekannt.": "Unstaffed shelter. Whether it is open is not known.",
    "Saison am 25.10.2026 beendet (Website). Ab 27.12.2026 wieder täglich offen. Ein Winterraum wird auf der Website nicht erwähnt.":
        "Closed: season ended 25 Oct 2026 (website). Open daily again from 27 Dec. No winter room mentioned.",
    "Sommersaison 11.06.–18.10.2026 (graubuenden.ch). Winteröffnung und Winterraum nicht gefunden.":
        "Closed: summer season was 11 Jun–18 Oct 2026 (graubuenden.ch). No winter opening or winter room found.",
    "Fahrplan nicht geprüft.": "Timetable not checked.",
    "Öffnungsstatus unbekannt.": "Whether it is open is not known.",
    "Laut OSM, kostenlos. Winterbetrieb unbekannt.": "Free, per OSM. Winter service unknown.",
    "Laut Fahrplan am 01.12.2026 8+ Abfahrten ab 07:00, z. B. 07:29 IR 38 nach Chur / Brig (RhB).":
        "Trains: 8+ departures from 07:00 on 1 Dec 2026 in the timetable, e.g. 07:29 IR 38 to Chur / Brig (RhB).",
    "Wetter wurde in dieser Datei nicht abgefragt; die App lädt die Prognose live.": "No forecast saved with this tour.",
    "swisstopo (Profil-Dienst api3.geo.admin.ch)": "swisstopo terrain",
    "WSL-Institut für Schnee- und Lawinenforschung SLF": "SLF avalanche bulletin",
    "OpenStreetMap (Overpass)": "OpenStreetMap",
    "BRouter (brouter.de) auf OpenStreetMap": "BRouter on OpenStreetMap",
    "Websites der Hütten und graubuenden.ch": "hut websites and graubuenden.ch",
    "transport.opendata.ch (Schweizer Fahrplan)": "Swiss timetable (transport.opendata.ch)",
}
EN.update({
    "Fahrplan Stand 28.11.2026: am So 29.11. und Mo 30.11. keine Abfahrt (transport.opendata.ch); die Linie verkehrt vermutlich nur im Sommer.":
        "No departures on Sun 29 or Mon 30 Nov in the timetable; the line probably runs in summer only.",
    "Winterraum laut grialetsch.ch offen; Schlafplatz über das Reservationstool reservieren.":
        "Winter room open according to grialetsch.ch; book a place online.",
    "Laut duerrboden.ch täglich 08:30–17:00, Küche 11:30–16:00; keine Saisonangabe, Übernachtung nur Juni–Oktober. Winterbetrieb nicht bestätigt.":
        "Daily 08:30–17:00 per duerrboden.ch, no season given; beds June–October only. Winter opening not confirmed.",
    "Saison am 25.10.2026 beendet (Website). Ab 27.12.2026 wieder täglich offen. kesch.ch erwähnt keinen Winterraum; laut Sekundärquellen 20 Plätze (siehe eigener Eintrag, nicht bestätigt).":
        "Closed: season ended 25 Oct 2026 (website), open daily again from 27 Dec. Winter room with 20 places per other sites, not confirmed.",
    "Winterraum mit 20 Plätzen laut bergwelten.com und skitourguru.com; kesch.ch erwähnt keinen Winterraum. Nicht bestätigt.":
        "Winter room with 20 places per bergwelten.com and skitourguru.com; the hut's website does not mention one. Not confirmed.",
    "Sommersaison 11.06.–18.10.2026 (graubuenden.ch). Winteröffnung auf graubuenden.ch nicht angegeben. Winterraum: siehe eigener Eintrag (20 Plätze laut Sekundärquellen, nicht bestätigt).":
        "Closed: summer season was 11 Jun–18 Oct 2026. Winter room with 20 places per other sites, not confirmed.",
    "Winterraum mit 20 Plätzen laut bergwelten.com und skitourguru.com; es-cha.ch war nicht erreichbar (HTTP 403). Nicht bestätigt.":
        "Winter room with 20 places per bergwelten.com and skitourguru.com; the hut's website could not be reached. Not confirmed.",
    "Öffnungszeiten laut OSM: 24/7; Saison unbekannt.": "Open 24/7 per OSM; season unknown.",
    "Trinkwasserqualität unbekannt. Im Winter eventuell abgestellt oder gefroren.": "Water quality unknown. May be turned off or frozen in winter.",
    "Trinkwasser laut OSM. Ende November eventuell abgestellt oder gefroren; nicht geprüft.": "Drinking water per OSM. May be turned off or frozen end of November; not checked.",
    "Trinkwasser laut OSM. Im Winter eventuell abgestellt oder gefroren.": "Drinking water per OSM. May be turned off or frozen in winter.",
    "Trinkwasserqualität unbekannt. Ende November eventuell abgestellt oder gefroren; nicht geprüft.": "Water quality unknown. May be turned off or frozen end of November; not checked.",
    "Das gespeicherte Lawinenbulletin gilt nur bis 29.11.2026 17:00. Für diesen Tag ist die Lage nicht beurteilt.":
        "The saved avalanche bulletin is valid only until 29 Nov 2026, 17:00; this day is not assessed.",
    "Bundesamt für Kommunikation BAKOM (Breitbandatlas)": "BAKOM coverage map",
    "Winterraum Grialetschhütte": "Winter room Grialetschhütte",
    "Winterraum Keschhütte": "Winter room Keschhütte",
    "Winterraum Chamanna d'Es-cha": "Winter room Es-cha",
    "Hütte ohne Namen": "Hut (no name)",
    "Restaurant": "Restaurant",
})
DAYS = {0: "Mon", 1: "Tue", 2: "Wed", 3: "Thu", 4: "Fri", 5: "Sat", 6: "Sun"}


def service(tt, date, mode=None, operator=None):
    """One line about the departures on the tour day from a stored timetable, and the last one (local minutes)."""
    days = (tt or {}).get("days") or {}
    if not days:
        return None, None
    day = date if date in days else sorted(days)[-1]
    info = days[day]
    if not info.get("count"):
        return "No departures that day in the timetable.", None
    what = {"Bahn": "Trains", "Bus": "Buses"}.get(mode or "", "Departures")
    parts, last = [], None
    for d in sorted(info.get("directions", []), key=lambda d: -d["count"])[:2]:
        if d["count"] < 2:
            continue
        n = d.get("typicalIntervalMin")
        every = "about hourly" if n and 50 <= n <= 70 else f"about every {n} min" if n else f"{d['count']} a day"
        parts.append(f"to {d['to']} {every} until {d['last']}")
        h, m = map(int, d["last"].split(":"))
        # the earliest of the last departures: the one you must not miss
        last = min(last or 9999, h * 60 + m)
    if not parts:
        return None, None
    d0 = datetime.fromisoformat(day)
    when = "" if day == date else f" (timetable for {DAYS[d0.weekday()]} {d0.day} {d0:%b})"
    return f"{what}{f' ({operator})' if operator else ''} {'; '.join(parts)}{when}.", last


# what is not known about a place when the tour says nothing more
UNKNOWN = {"water": "May be turned off in winter; not checked.", "stop": "Timetable not checked."}
WORDS = [(r"^Über die Route zurück nach ", "Back along the route to "), (r"^Über die Route weiter nach ", "On along the route to "),
         (r"^Abstieg nach ", ""),
         (r"^Hangneigung bis (\d+)° \(swissALTI3D, 25 m links und rechts des Wegs\)\. Bei Schnee Lawinen- und Rutschgelände\. Hänge oberhalb des Wegs sind nicht beurteilt\.$",
          r"Slopes up to \1° (swissALTI3D, 25 m either side of the path). Avalanche and slide terrain in snow. Slopes above the path not assessed."),
         (r"^Das gespeicherte Lawinenbulletin gilt nur bis (\d+)\.(\d+)\.(\d+) (\d+:\d+)\..*", r"The saved avalanche bulletin is valid only until \1.\2.\3 \4; this day is not assessed."),
         (r"\(Bahnhof RhB\)", "(RhB station)"), (r"\(Bus, Flüelastrasse\)", "(bus, Flüela road)"),
         (r"\(Bahnhof\)", "(station)"), (r"^Winterraum ", "Winter room "), (r"^Quelle ", "Spring "), (r"\(Bergbahn\)", "(lift)"), (r"\(Bus\)", "(bus)"), (r"\bBerggasthaus\b", "Mountain inn"),
         (r"\bab\b", "from"), (r"\bnach\b", "to"), (r"\büber\b", "via"), (r"^Bahn\b", "Lift"),
         (r"\bTalstation\b", "valley station")]

# contract kinds -> the app's place kinds (Answer.swift POI_KIND)
KINDS = {"water": "water", "meal": "food", "restaurant": "food", "hut": "hut", "transit_stop": "stop", "toilet": "wc", "shelter": "shelter"}


def en(s):
    if s in EN:
        return EN[s]
    for a, b in WORDS:
        s = re.sub(a, b, s)
    return s


def read(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load():
    if len(sys.argv) > 1:
        return read(sys.argv[1])
    return read(EXAMPLE)


def instant(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def din_minutes(dist_m, up_m, down_m):
    """DIN 33466: 4 km/h, 300 m/h up, 500 m/h down; the larger part plus half the smaller."""
    h = dist_m / 1000 / 4 * 60
    v = up_m / 300 * 60 + down_m / 500 * 60
    return max(h, v) + min(h, v) / 2


def metres(a, b):
    x = math.radians(b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2))
    y = math.radians(b[1] - a[1])
    return math.hypot(x, y) * 6371000


def main():
    src = load()
    extras = read(sys.argv[2]) if len(sys.argv) > 2 else {}
    tz = ZoneInfo(src["timeZone"])
    start = instant(src["stages"][0]["departureAt"])
    local_start = start.astimezone(tz)
    evidence = {e["id"]: e for e in src.get("evidence", []) + ([extras["evidence"]] if "evidence" in extras else [])}

    def source(ev_ids):
        e = next((evidence[i] for i in ([ev_ids] if isinstance(ev_ids, str) else ev_ids or []) if i in evidence), None)
        if not e:
            return "saved tour"
        name = en(e["provider"]["name"])
        return f"{name} (synthetic)" if e.get("synthetic") else name

    points, runs_samples, offset = [], [], 0.0
    stage_km = {}
    weather_ev = None
    for st in src["stages"]:
        stage_km[st["id"]] = offset
        # a stage starts where the last one ended; keep that point once, with the arrival
        # time, so the rest in between counts as standing there
        for p in st["profile"][1 if points else 0:]:
            lon, lat = p["position"]
            points.append({
                "km": round((offset + p["distanceM"]) / 1000, 3),
                "lat": lat, "lon": lon, "ele": p["elevationM"],
                "t": round((instant(p["at"]) - start).total_seconds() / 60, 1),
            })
            weather = p.get("weather") or {}
            weather_ev = weather_ev or weather.get("evidenceId")
            w = weather.get("values")
            if w is None:
                runs_samples.append(None)
            else:
                t, v = w["temperatureC"], w["windSpeedKmh"]
                # wind chill (Environment Canada), only defined for cold and wind
                feels = 13.12 + 0.6215 * t - 11.37 * v ** 0.16 + 0.3965 * t * v ** 0.16 if t <= 10 and v >= 4.8 else t
                runs_samples.append({
                    "tempC": t, "feelsC": round(feels, 1), "precipMm": w["precipitationMmPerH"],
                    "precipProb": None, "gustKmh": w["windGustKmh"], "code": None,
                })
        offset += st["distanceM"]

    def route_km(stage_id, m):
        return round((stage_km[stage_id] + m) / 1000, 3)

    def route_point(km):
        return min(points, key=lambda p: abs(p["km"] - km))

    # minutes back to the start on the same way, walked downhill where it went up
    back = [0.0]
    for a, b in zip(points, points[1:]):
        d = (b["km"] - a["km"]) * 1000
        rise = b["ele"] - a["ele"]
        back.append(back[-1] + din_minutes(d, max(0, -rise), max(0, rise)))
    for p, tb in zip(points, back):
        p["tBack"] = round(tb, 1)

    moving = sum(din_minutes(st["distanceM"], st["ascentM"], st["descentM"]) for st in src["stages"])
    total = points[-1]["t"]
    rests = sum((instant(b["departureAt"]) - instant(a["arrivalAt"])).total_seconds() / 60
                for a, b in zip(src["stages"], src["stages"][1:]))

    day = next((d for d in src.get("daylight", []) if d["date"] == local_start.date().isoformat()), None)

    def local_min(s):
        d = instant(s).astimezone(tz)
        return d.hour * 60 + d.minute

    hazards = []
    for h in src.get("hazards", []):
        until = (h.get("window") or {}).get("until")
        hazards.append({
            "id": h["id"], "kind": h["category"],
            # a bulletin is only good for its day
            "title": en(h["title"]) + (f" (bulletin until {instant(until).astimezone(tz):%-d %b %H:%M})" if until and h["category"] == "recent_snow" else ""),
            "severity": "danger" if h["severity"] == "hazard" else "caution",
            "fromKm": route_km(h["stageId"], h["fromM"]), "toKm": route_km(h["stageId"], h["toM"]),
            "detail": en(h.get("detail") or "") + (f" Until about {instant(until).astimezone(tz):%H:%M}." if until and not re.search(r"\d:\d\d", h.get("detail") or "") else ""),
            "source": source(h.get("evidenceIds")),
        })

    stops = [f for f in src.get("food", []) + extras.get("food", []) if f.get("type") == "stop"]
    other = [p for p in (src.get("prep") or {}).get("otherPlaces", []) if p.get("kind") in ("water", "restaurant")]
    places = src.get("places", []) + other + stops + extras.get("places", [])
    stage_date = {st["id"]: instant(st["departureAt"]).astimezone(tz).date().isoformat() for st in src["stages"]}
    timetables = ((src.get("prep") or {}).get("timetables") or {}).get("stops") or {}
    real = [p for p in places if not evidence.get(p.get("evidenceId"), {}).get("synthetic")]
    if real:
        places = real  # invented stops only when nothing real is known
    # an inn listed as a food stop and as a hut is one place
    huts = {p["label"] for p in places if p.get("kind") == "hut"}
    places = [p for p in places if not (p.get("kind") == "meal" and p["label"] in huts)]
    pois = []
    for p in places:
        km = route_km(p["stageId"], p["distanceM"])
        on = route_point(km)
        off = p.get("offRouteM")
        if off is None:
            off = metres((on["lon"], on["lat"]), p["position"])
        kind = KINDS.get(p["kind"], p["kind"])
        line, last_dep = service(p.get("timetable"), stage_date[p["stageId"]], p.get("mode"), p.get("operator")) if p.get("timetable") else (None, None)
        note = line or (en(p["detail"]) if p.get("detail") else
                        {"unknown": UNKNOWN.get(kind, "Opening not checked."), "unavailable": "Closed or not running now."}.get(p.get("availability")))
        if note and re.search(r"[äöüß]|\b(laut|und|nicht|Uhr|Abfahrt)\b", note):
            print(f"untranslated: {note}", file=sys.stderr)
        # the same fountain from two lists
        if kind == "water" and any(q["kind"] == "water" and abs(q["km"] - km) < 0.1 and abs(q["offRouteM"] - off) < 40 for q in pois):
            continue
        pois.append({
            "kind": kind, "name": en(p["label"]), "lon": p["position"][0], "lat": p["position"][1],
            "km": km, "offRouteM": round(off), "note": note, "source": source(p.get("evidenceId")),
            **({"lastMin": last_dep} if last_dep else {}),
        })
    # passes and lakes on the way, for "next: Scalettapass in 2.4 km"
    landmarks = []
    for p in (src.get("prep") or {}).get("otherPlaces", []):
        if (p.get("kind") == "pass" and p.get("offRouteM", 1e9) <= 250) or (p.get("kind") == "lake" and p.get("offRouteM", 1e9) <= 100):
            landmarks.append({"name": en(p["label"]), "kind": p["kind"], "km": route_km(p["stageId"], p["distanceM"]),
                              "ele": p.get("elevationM")})
    landmarks.sort(key=lambda x: x["km"])

    ways = []
    closed = {p["label"] for p in src.get("places", []) if p.get("kind") == "transit_stop" and p.get("availability") == "unavailable"}
    for x in src.get("exits", []) + extras.get("exits", []):
        name = en(re.sub(r"\s*\(geschätzt[^)]*\)", "", x["label"]))
        target = (x.get("to") or {}).get("name")
        stop_id = x.get("targetStopId") or (x.get("stop") or {}).get("stopId")
        # "Davos Dischma, Dürrboden" and "Davos Dischma, Dürrboden (Bus)" are one stop
        tt_id = stop_id or next((k for k, t in timetables.items() if target and t.get("label", "").split(" (")[0] == target), None)
        tt = timetables.get(tt_id) if tt_id else None
        if tt:
            target = tt.get("label", target)
        if target and x.get("evidenceId") in ("ev-exits", "ev-exits-oev"):
            short = en(target)
            name = f"to {short}"  # ahead or back is said by the answer
        note, last, daytime = "Estimated, not walked.", None, False
        if tt:
            line, last = service(tt, stage_date[x["stageId"]], (x.get("stop") or {}).get("mode") or ("Bahn" if "Bahnhof" in (target or "") else "Bus"))
            night = x.get("allDayService") is False or ("Dürrboden" in target and not any(
                d.get("typicalIntervalMin") for d in (tt.get("days", {}).get(stage_date[x["stageId"]]) or {}).get("directions", [])))
            if night:
                note += f" Night bus only there, last {last // 60:02d}:{last % 60:02d}." if last else " Night bus only there."
            elif line:
                note += " " + line
                daytime = True
        elif target in closed:
            note += " No bus from there on the tour days."
        ways.append({
            "name": name, "km": route_km(x["stageId"], x["distanceM"]),
            "lengthKm": round(x.get("lengthM", 0) / 1000, 3), "upM": x.get("ascentM", 0), "downM": x.get("descentM", 0),
            "minutes": x.get("durationMin", 0), "note": note, "source": source(x.get("evidenceId")),
            "line": (x.get("geometry") or {}).get("coordinates"), "lastMin": last, "daytime": daytime if tt or target in closed else None,
        })

    gaps = []
    if src.get("synthetic"):
        gaps.append({"title": "Example tour", "detail": "Invented line, elevations and weather, not for navigation."})
    for u in src.get("unassessed", []):
        st = next(s for s in src["stages"] if s["id"] == u["stageId"])
        reason = en(u["reason"]) if u.get("reason") else "No forecast for this stretch."
        gap = {"title": f"Not checked ({st['name']})", "detail": reason}
        if reason != u.get("reason") and gap not in gaps:
            gaps.append(gap)
        elif not u.get("reason"):
            gaps.append({"title": "Not checked", "detail": f"Weather and hazards on {st['name']} (no forecast for this stretch)."})
    status = {"not_checked": "not checked", "unavailable": "not reachable", "stale": "out of date", "unsupported_region": "does not cover the area"}
    for e in evidence.values():
        if e["status"] != "ok":
            gaps.append({"title": "Source missing", "detail": f"{en((e.get('model') or e['provider'])['name'])} ({e['kind']}): {status.get(e['status'], e['status'])}."})
    if not ways:
        gaps.append({"title": "Ways down", "detail": "No ways down saved for this tour."})
    cover = (src.get("prep") or {}).get("mobileCoverage") or {}
    for g in cover.get("gaps4g", []):
        st = next(x for x in src["stages"] if x["id"] == g["stageId"])
        gaps.append({"title": f"No mobile coverage shown ({st['name']})",
                     "detail": f"km {g['fromM'] / 1000:.1f}–{g['toM'] / 1000:.1f} of this stage on the BAKOM 4G map; 112 may still get through."})
    no_signal = [[route_km(g["stageId"], g["fromM"]), route_km(g["stageId"], g["toM"])] for g in cover.get("gaps4g", [])]
    # coverage classes along the route (4G map): all3 / lt3 / none
    coverage = [[route_km(r["stageId"], r["fromM"]), route_km(r["stageId"], r["toM"]), r["value"]]
                for r in cover.get("runs", []) if r.get("layer", "4g") == "4g"]
    prep = src.get("prep") or {}
    # peaks, glaciers and lakes around the route, for "which peak is that"
    sights = []
    for p in prep.get("otherPlaces", []):
        if p.get("kind") in ("peak", "lake") and p.get("position"):
            sights.append({"name": en(p["label"]), "kind": p["kind"], "lon": p["position"][0], "lat": p["position"][1], "ele": p.get("elevationM")})
    glaciers = [{"name": g["name"], "km": g["closestAt"]["tourKm"], "offRouteM": g["minDistanceM"]}
                for g in prep.get("glaciersNearby", []) if g.get("name")]
    # signposts and defibrillators on the way, for orientation and emergencies
    marks = []
    for p in prep.get("otherPlaces", []):
        if p.get("kind") in ("guidepost", "emergency", "hospital") and p.get("position"):
            marks.append({"kind": {"emergency": "aed"}.get(p["kind"], p["kind"]), "name": en(p["label"]) if p["kind"] != "emergency" else "Defibrillator",
                          "km": route_km(p["stageId"], p["distanceM"]), "offRouteM": p.get("offRouteM", 0),
                          "lon": p["position"][0], "lat": p["position"][1]})
    # the avalanche bulletin snapshot and its regions along the route
    av = prep.get("avalancheRegions") or {}
    snap = av.get("snapshot")
    avalanche = None
    if snap:
        avalanche = {
            "validFrom": snap["validFrom"], "validUntil": snap["validUntil"], "retrievedAt": snap.get("retrievedAt"), "source": "SLF avalanche bulletin",
            "rating": (snap.get("dangerRatings") or [{}])[0].get("mainValue"),
            "subdivision": ((snap.get("dangerRatings") or [{}])[0].get("customData") or {}).get("CH", {}).get("subdivision"),
            "problems": [{"type": q["type"], "lowerBound": int(q.get("elevation", {}).get("lowerBound") or 0) or None, "aspects": q.get("aspects", []),
                          "comment": re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", q.get("comment") or "")).strip()} for q in snap.get("problems", [])],
            "regions": [[route_km(r["stageId"], r["fromM"]), route_km(r["stageId"], r["toM"]), r["regionName"]] for r in av.get("alongRoute", [])],
        }
    official = {o["stageId"]: o.get("time") for o in (prep.get("official") or {}).get("stages", [])}
    numbers = [{"number": n["number"], "label": {"1414": "Rega air rescue", "112": "Emergency (any network)", "144": "Ambulance", "117": "Police"}.get(n["number"], n["name"])}
               for n in ((src.get("prep") or {}).get("emergency") or {}).get("numbers", [])]

    run_ev = evidence.get(weather_ev) if weather_ev else None
    weather = None
    if run_ev and any(runs_samples):
        name = en((run_ev.get("model") or run_ev["provider"])["name"])
        weather = {"runs": [{
            "model": f"{name} (synthetic)" if run_ev.get("synthetic") or src.get("synthetic") else name,
            "issuedAt": run_ev.get("issuedAt"), "fetchedAt": run_ev["checkedAt"], "samples": runs_samples,
        }]}

    # several days: the app answers for one stage at a time
    stages = []
    for st in src["stages"]:
        dep = instant(st["departureAt"]).astimezone(tz)
        sun = next((d for d in src.get("daylight", []) if d["date"] == dep.date().isoformat()), None)
        stages.append({
            "id": st["id"], "name": st["name"], "startName": en(st["from"]["name"]), "endName": en(st["to"]["name"]),
            "fromKm": round(stage_km[st["id"]] / 1000, 3), "toKm": round((stage_km[st["id"]] + st["distanceM"]) / 1000, 3),
            "date": dep.date().isoformat(), "startMin": dep.hour * 60 + dep.minute,
            "startT": round((instant(st["departureAt"]) - start).total_seconds() / 60, 1),
            "officialTime": None,
            "sun": {"sunriseMin": local_min(sun["sunriseAt"]), "sunsetMin": local_min(sun["sunsetAt"]), "source": "computed"} if sun else None,
        })
    days = {x["date"] for x in stages}
    for x in stages:
        x["officialTime"] = ({o["stageId"]: o.get("time") for o in ((src.get("prep") or {}).get("official") or {}).get("stages", [])}).get(x["id"])

    out = {
        "format": "wander.tour", "version": 1,
        "id": src["id"], "title": src["title"].replace("→", "–"),
        "startName": en(src["stages"][0]["from"]["name"]), "endName": en(src["stages"][-1]["to"]["name"]),
        "date": local_start.date().isoformat(), "timezone": src["timeZone"],
        "startMin": local_start.hour * 60 + local_start.minute,
        "savedAt": instant(src["generatedAt"]).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "route": {
            "points": points, "distanceKm": round(offset / 1000, 3),
            "upM": sum(s["ascentM"] for s in src["stages"]), "downM": sum(s["descentM"] for s in src["stages"]),
            "source": source("ev-route") if "ev-route" in evidence else "saved tour",
        },
        "timeModel": {"method": "times from the tour plan", "restMinPerHour": round(rests / moving * 60, 1), "paceFactor": round(total / (moving + rests), 2)},
        "sun": {"sunriseMin": local_min(day["sunriseAt"]), "sunsetMin": local_min(day["sunsetAt"]), "source": "computed"} if day else None,
        "weather": weather,
        "hazards": hazards, "gaps": gaps, "pois": pois, "waysDown": ways or None,
        "stages": stages if len(days) > 1 else None,
        "emergencyNumbers": numbers or None,
        "landmarks": landmarks or None,
        "coverage": coverage or None,
        "sights": sights or None,
        "glaciers": glaciers or None,
        "marks": marks or None,
        "avalanche": avalanche,
        "noCoverage": no_signal or None,
    }
    json.dump(out, sys.stdout, ensure_ascii=False, separators=(",", ":"))
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
