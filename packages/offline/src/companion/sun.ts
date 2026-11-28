// Sunrise and sunset from the sunrise equation, for days the tour has no
// daylight record for. Geometric horizon only; a few minutes off.

const rad = Math.PI / 180;

function offsetMin(date: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
  );
  return Math.round((asUtc - date.getTime()) / 60_000);
}

/** Local minutes after midnight on `date` (YYYY-MM-DD), or null in polar day or night. */
export function sunTimes(
  lat: number,
  lon: number,
  date: string,
  timeZone: string,
): { sunriseMin: number; sunsetMin: number } | null {
  const noon = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(noon.getTime())) return null;
  const julian = noon.getTime() / 86_400_000 + 2440587.5;
  const n = Math.round(julian - 2451545.0 + 0.0008);
  const meanNoon = n - lon / 360;
  const anomaly = (357.5291 + 0.98560028 * meanNoon) % 360;
  const center =
    1.9148 * Math.sin(anomaly * rad) + 0.02 * Math.sin(2 * anomaly * rad) + 0.0003 * Math.sin(3 * anomaly * rad);
  const lambda = (anomaly + center + 180 + 102.9372) % 360;
  const transit = 2451545.0 + meanNoon + 0.0053 * Math.sin(anomaly * rad) - 0.0069 * Math.sin(2 * lambda * rad);
  const declination = Math.asin(Math.sin(lambda * rad) * Math.sin(23.4397 * rad));
  const cosH =
    (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(declination)) /
    (Math.cos(lat * rad) * Math.cos(declination));
  if (cosH < -1 || cosH > 1) return null;
  const hourAngle = Math.acos(cosH) / rad;
  const toLocal = (julianDay: number): number => {
    const ms = (julianDay - 2440587.5) * 86_400_000;
    const utcMin = (((ms / 60_000) % 1440) + 1440) % 1440;
    return Math.round(utcMin + offsetMin(new Date(ms), timeZone));
  };
  return { sunriseMin: toLocal(transit - hourAngle / 360), sunsetMin: toLocal(transit + hourAngle / 360) };
}
