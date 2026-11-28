export * from './line.ts';
export * from './regions.ts';
export * from './glaciers.ts';
export * from './huts.ts';
export * from './corridor.ts';
export * from './terrain.ts';
export * from './places.ts';
export * from './enrich.ts';

export interface RouteBulletinSummary {
  providerName: string;
  sourceUrl: string;
  status: 'ok' | 'unavailable' | 'unsupported_region' | 'not_checked';
  checkedAt: string;
  stages: { id: string; maxLevel: number; validFrom: string; validUntil: string }[];
}
