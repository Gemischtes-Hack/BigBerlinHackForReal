// Same NOAA solar calculator equations as @wander/contracts uses to build the
// example's daylight (src/fixtures/solar.ts). The contracts package does not
// export them, and the window search needs sun times for every candidate date.
// If contracts exports solarDay, import it from there and delete this file.
const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;
const rad = (degrees: number): number => (degrees * Math.PI) / 180;
const deg = (radians: number): number => (radians * 180) / Math.PI;

/** Zenith angles used by the NOAA solar calculator. */
const SUNRISE_ZENITH = 90.833;
const CIVIL_TWILIGHT_ZENITH = 96;

export interface SolarDay {
  /** Epoch milliseconds, rounded to the minute. */
  civilDawn: number;
  sunrise: number;
  sunset: number;
  civilDusk: number;
}

/**
 * Sun times for one UTC calendar day from the NOAA solar calculator equations.
 * This is the geometric horizon: mountains that hide the sun are not modelled.
 */
export function solarDay(utcMidnightMs: number, longitude: number, latitude: number): SolarDay {
  const julianDay = (utcMidnightMs + MS_PER_DAY / 2) / MS_PER_DAY + 2440587.5;
  const t = (julianDay - 2451545) / 36525;

  const meanLongitude = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const meanAnomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const centre =
    Math.sin(rad(meanAnomaly)) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(rad(2 * meanAnomaly)) * (0.019993 - 0.000101 * t) +
    Math.sin(rad(3 * meanAnomaly)) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const apparentLongitude = meanLongitude + centre - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const meanObliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliquity = meanObliquity + 0.00256 * Math.cos(rad(omega));
  const declination = Math.asin(Math.sin(rad(obliquity)) * Math.sin(rad(apparentLongitude)));

  const y = Math.tan(rad(obliquity / 2)) ** 2;
  const equationOfTimeMin =
    4 *
    deg(
      y * Math.sin(2 * rad(meanLongitude)) -
        2 * eccentricity * Math.sin(rad(meanAnomaly)) +
        4 * eccentricity * y * Math.sin(rad(meanAnomaly)) * Math.cos(2 * rad(meanLongitude)) -
        0.5 * y * y * Math.sin(4 * rad(meanLongitude)) -
        1.25 * eccentricity * eccentricity * Math.sin(2 * rad(meanAnomaly)),
    );
  const solarNoonMin = 720 - 4 * longitude - equationOfTimeMin;

  const hourAngle = (zenith: number): number =>
    deg(
      Math.acos(
        Math.cos(rad(zenith)) / (Math.cos(rad(latitude)) * Math.cos(declination)) -
          Math.tan(rad(latitude)) * Math.tan(declination),
      ),
    );
  const at = (minutes: number): number => utcMidnightMs + Math.round(minutes) * MS_PER_MINUTE;

  return {
    civilDawn: at(solarNoonMin - 4 * hourAngle(CIVIL_TWILIGHT_ZENITH)),
    sunrise: at(solarNoonMin - 4 * hourAngle(SUNRISE_ZENITH)),
    sunset: at(solarNoonMin + 4 * hourAngle(SUNRISE_ZENITH)),
    civilDusk: at(solarNoonMin + 4 * hourAngle(CIVIL_TWILIGHT_ZENITH)),
  };
}
