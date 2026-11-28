import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { clamp } from '../tour/geometry.ts';
import type { LngLat } from '../tour/model.ts';
import { useSurface, type Insets } from './surface.ts';

/** Keeps an element on a geographic position as the map moves. */
export function Anchored({ lngLat, className, children }: { lngLat: LngLat; className: string; children?: ReactNode }) {
  const surface = useSurface();
  const ref = useRef<HTMLDivElement>(null);
  const [lng, lat] = lngLat;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const place = () => {
      const point = surface.project([lng, lat]);
      element.style.transform = `translate3d(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px, 0)`;
    };
    place();
    return surface.subscribe(place);
  }, [surface, lng, lat]);

  return (
    <div ref={ref} className={`anchored ${className}`}>
      {children}
    </div>
  );
}

const CALLOUT_GAP = 20;
const EDGE = 8;

/** A panel next to a position that stays inside the space the panels leave free. */
export function Callout({ lngLat, insets, children }: { lngLat: LngLat; insets: Insets; children: ReactNode }) {
  const surface = useSurface();
  const ref = useRef<HTMLDivElement>(null);
  const [lng, lat] = lngLat;

  useLayoutEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const place = () => {
      const point = surface.project([lng, lat]);
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const minX = insets.left + EDGE;
      const maxX = parent.clientWidth - insets.right - EDGE - width;
      const x = clamp(point.x - width / 2, minX, Math.max(minX, maxX));
      const minY = insets.top + EDGE;
      const maxY = parent.clientHeight - insets.bottom - EDGE - height;
      const above = point.y - CALLOUT_GAP - height;
      const below = point.y + CALLOUT_GAP;
      // Above the place when it fits, else below, else wherever more of it stays in the free space.
      const y = above >= minY ? above : below <= maxY ? below : clamp(above, minY, Math.max(minY, maxY));
      element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    };
    place();
    const unsubscribe = surface.subscribe(place);
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => {
      unsubscribe();
      observer.disconnect();
    };
  }, [surface, lng, lat, insets.top, insets.right, insets.bottom, insets.left]);

  return (
    <div ref={ref} className="anchored map-callout panel">
      {children}
    </div>
  );
}
