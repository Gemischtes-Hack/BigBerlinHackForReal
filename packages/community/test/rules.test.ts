import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { addReport, canDelete, canView, figuresFromTour, HIDE_AFTER_REPORTS } from '../src/index.ts';
import type { SharedRoute, Viewer } from '../src/index.ts';

const owner: Viewer = { userId: 'anna', teamIds: ['alpine-club'] };
const teammate: Viewer = { userId: 'ben', teamIds: ['alpine-club'] };
const stranger: Viewer = { userId: 'cleo', teamIds: [] };

function route(overrides: Partial<SharedRoute> = {}): SharedRoute {
  return {
    id: 'r1',
    ownerId: 'anna',
    title: 'Schwarzsee',
    visibility: 'public',
    teamId: null,
    sharedAt: '2026-11-28T10:00:00Z',
    timeZone: exampleTour.timeZone,
    sourceTourId: exampleTour.id,
    synthetic: true,
    figures: figuresFromTour(exampleTour),
    reports: [],
    moderation: 'visible',
    ...overrides,
  };
}

test('figures sum the stages in contract units and leave difficulty unavailable', () => {
  const figures = figuresFromTour(exampleTour);
  const distance = exampleTour.stages.reduce((sum, stage) => sum + stage.distanceM, 0);
  assert.equal(figures.distanceM, distance);
  assert.ok(figures.durationS > 0);
  assert.equal(figures.difficulty, null);
});

test('private routes are visible only to the owner', () => {
  const r = route({ visibility: 'private' });
  assert.equal(canView(r, owner), true);
  assert.equal(canView(r, teammate), false);
  assert.equal(canView(r, null), false);
});

test('team routes are visible to members of that team only', () => {
  const r = route({ visibility: 'team', teamId: 'alpine-club' });
  assert.equal(canView(r, teammate), true);
  assert.equal(canView(r, stranger), false);
  assert.equal(canView(r, null), false);
});

test('public routes are visible to anonymous readers', () => {
  assert.equal(canView(route(), null), true);
});

test('only the owner may delete', () => {
  assert.equal(canDelete(route(), owner), true);
  assert.equal(canDelete(route(), teammate), false);
  assert.equal(canDelete(route(), null), false);
});

test('distinct reports hide a route from everyone but the owner', () => {
  const r = route();
  assert.equal(addReport(r, { reporterId: 'anna', reason: 'x', at: r.sharedAt }), 'own-route');
  assert.equal(addReport(r, { reporterId: 'ben', reason: 'x', at: r.sharedAt }), 'recorded');
  assert.equal(addReport(r, { reporterId: 'ben', reason: 'x', at: r.sharedAt }), 'duplicate');
  for (let i = 0; i < HIDE_AFTER_REPORTS - 1; i++) addReport(r, { reporterId: `u${i}`, reason: 'x', at: r.sharedAt });
  assert.equal(r.moderation, 'hidden');
  assert.equal(canView(r, stranger), false);
  assert.equal(canView(r, owner), true);
});
