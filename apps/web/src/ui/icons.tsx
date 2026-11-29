import type { SVGProps } from 'react';
import type { HazardSeverity } from '../tour/model.ts';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 20, children, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" {...rest}>
      {children}
    </svg>
  );
}

const stroke = { stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/**
 * Severity is carried by shape as well as colour: a filled triangle for
 * hazard, an outlined diamond for caution.
 */
export function SeverityIcon({ severity, ...rest }: IconProps & { severity: HazardSeverity }) {
  return severity === 'hazard' ? (
    <Icon {...rest}>
      <path d="M10 2.2 18.6 17H1.4L10 2.2Z" fill="currentColor" />
      <path d="M10 7.6v4.6" stroke="var(--icon-knockout, #fff)" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="10" cy="14.6" r="1.05" fill="var(--icon-knockout, #fff)" />
    </Icon>
  ) : (
    <Icon {...rest}>
      <path d="M10 1.8 18.2 10 10 18.2 1.8 10 10 1.8Z" {...stroke} />
      <path d="M10 6.4v4.4" {...stroke} />
      <circle cx="10" cy="13.6" r="1.05" fill="currentColor" />
    </Icon>
  );
}

export const PlayIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6.5 4.2v11.6L16 10 6.5 4.2Z" fill="currentColor" />
  </Icon>
);

export const PauseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 4.5h2.8v11H6zM11.2 4.5H14v11h-2.8z" fill="currentColor" />
  </Icon>
);

export const ChevronIcon = ({ direction, ...p }: IconProps & { direction: 'up' | 'down' | 'left' | 'right' }) => {
  const rotation = { up: 0, right: 90, down: 180, left: 270 }[direction];
  return (
    <Icon {...p}>
      <path d="m5 12.5 5-5 5 5" {...stroke} transform={`rotate(${rotation} 10 10)`} />
    </Icon>
  );
};

export const CloseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="m5.5 5.5 9 9m0-9-9 9" {...stroke} />
  </Icon>
);

export const SlidersIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 6h7m4 0h3M3 14h3m4 0h7" {...stroke} />
    <circle cx="12" cy="6" r="2" {...stroke} />
    <circle cx="8" cy="14" r="2" {...stroke} />
  </Icon>
);

export const CenterRouteIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 7V3h4m7 0h4v4m0 6v4h-4m-7 0h-4v-4M6 12.5l3-5 3 4 2-3" {...stroke} />
  </Icon>
);

export const TargetIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="5.5" {...stroke} />
    <path d="M10 1.8v3M10 15.2v3M1.8 10h3M15.2 10h3" {...stroke} />
  </Icon>
);

export const KeyboardIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="2" y="5" width="16" height="10" rx="2" {...stroke} />
    <path d="M5.5 8.5h1M9.5 8.5h1M13.5 8.5h1M6.5 12h7" {...stroke} />
  </Icon>
);

export const MicIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="7" y="2.2" width="6" height="10" rx="3" {...stroke} />
    <path d="M4.2 9.4a5.8 5.8 0 0 0 11.6 0M10 15.2v2.6" {...stroke} />
  </Icon>
);
