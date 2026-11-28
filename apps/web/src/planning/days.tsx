import type { OvernightType } from '@wander/planning';
import type { ThemeName } from '@wander/theme';

/**
 * One colour per hiking day on the map and in the day list. They avoid the
 * caution and hazard hues; the day number is always shown next to the
 * colour, so colour is never the only cue.
 */
const DAY_COLORS: Record<ThemeName, readonly string[]> = {
  light: ['#1C6C50', '#2F5FA8', '#7A4AA8', '#0E7C8C', '#6B5B3A', '#A23C78', '#3D7A1E'],
  dark: ['#77D7AE', '#8DB4F2', '#C7A6EE', '#6FD3DE', '#D6C39A', '#EE9CCB', '#A9DC7E'],
};

export const dayColor = (theme: ThemeName, dayIndex: number) => DAY_COLORS[theme][dayIndex % DAY_COLORS[theme].length]!;

const stroke = { stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;

/** Small line icons for overnight types; the type is also written out in text. */
export function OvernightIcon({ type }: { type: OvernightType }) {
  return (
    <svg width={16} height={16} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      {type === 'hut' && (
        <>
          <path d="M3 10 10 4l7 6" {...stroke} />
          <path d="M5 9v7h10V9" {...stroke} />
          <path d="M8.5 16v-4h3v4" {...stroke} />
        </>
      )}
      {type === 'campsite' && (
        <>
          <path d="M2.5 16 10 4l7.5 12Z" {...stroke} />
          <path d="M10 10.5 7.5 16M10 10.5l2.5 5.5" {...stroke} />
        </>
      )}
      {type === 'hotel' && (
        <>
          <path d="M3 6v10M3 12h14v4" {...stroke} />
          <path d="M6 12V9.5h4.5a3 3 0 0 1 3 3" {...stroke} />
        </>
      )}
      {type === 'wild' && <path d="M14.5 13.5A6 6 0 0 1 8 4a6 6 0 1 0 6.5 9.5Z" {...stroke} />}
      {type === 'none' && (
        <>
          <path d="M5 17V3.5" {...stroke} />
          <path d="M5 4h9l-2 3 2 3H5" {...stroke} />
        </>
      )}
    </svg>
  );
}
