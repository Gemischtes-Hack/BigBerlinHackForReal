import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Tour } from '@wander/contracts';
import { parseTour } from '@wander/contracts';
import { addReport, canDelete, canView, figuresFromTour, isOwner, isVisibility } from '@wander/community';
import type { SharedRoute, Viewer } from '@wander/community';
import { viewerFromRequest } from './identity.ts';
import type { CommunityStore } from './store.ts';

export interface CommunityDeps {
  store: CommunityStore;
  /** Tour shared when the request carries none (the versioned example). */
  defaultTour: Tour;
  now: () => number;
}

/** What a reader gets. Reporter identities stay with the owner. */
function present(route: SharedRoute, viewer: Viewer | null) {
  const { reports, ...rest } = route;
  return isOwner(route, viewer) ? { ...rest, reportCount: reports.length } : rest;
}

interface CreateBody {
  title?: unknown;
  visibility?: unknown;
  teamId?: unknown;
  tour?: unknown;
}

export function registerCommunityRoutes(app: FastifyInstance, deps: CommunityDeps): void {
  const { store } = deps;

  app.get('/community/routes', async (request) => {
    const viewer = viewerFromRequest(request);
    const routes = store
      .all()
      .filter((route) => canView(route, viewer))
      .sort((a, b) => b.sharedAt.localeCompare(a.sharedAt));
    return { routes: routes.map((route) => present(route, viewer)) };
  });

  app.get<{ Params: { id: string } }>('/community/routes/:id', async (request, reply) => {
    const viewer = viewerFromRequest(request);
    const route = store.get(request.params.id);
    if (!route || !canView(route, viewer)) return reply.code(404).send({ error: 'not_found' });
    return present(route, viewer);
  });

  app.post<{ Body: CreateBody }>('/community/routes', async (request, reply) => {
    const viewer = viewerFromRequest(request);
    if (!viewer) return reply.code(401).send({ error: 'sign_in_required' });
    const body = request.body ?? {};
    const visibility = body.visibility ?? 'private';
    if (!isVisibility(visibility)) return reply.code(400).send({ error: 'invalid_visibility' });
    const teamId = visibility === 'team' ? body.teamId : null;
    if (visibility === 'team' && (typeof teamId !== 'string' || !viewer.teamIds.includes(teamId))) {
      return reply.code(400).send({ error: 'team_not_joined' });
    }
    let tour = deps.defaultTour;
    if (body.tour !== undefined) {
      const parsed = parseTour(body.tour);
      if (parsed.outcome === 'incompatible' || parsed.outcome === 'invalid') {
        return reply.code(400).send({ error: 'invalid_tour', outcome: parsed.outcome });
      }
      tour = parsed.tour;
    }
    const title = typeof body.title === 'string' && body.title.trim() !== '' ? body.title.trim().slice(0, 120) : tour.title;
    const route: SharedRoute = {
      id: randomUUID(),
      ownerId: viewer.userId,
      title,
      visibility,
      teamId: (teamId as string | null) ?? null,
      sharedAt: new Date(deps.now()).toISOString(),
      timeZone: tour.timeZone,
      sourceTourId: tour.id,
      synthetic: tour.synthetic,
      figures: figuresFromTour(tour),
      reports: [],
      moderation: 'visible',
    };
    store.put(route);
    return reply.code(201).send(present(route, viewer));
  });

  app.delete<{ Params: { id: string } }>('/community/routes/:id', async (request, reply) => {
    const viewer = viewerFromRequest(request);
    if (!viewer) return reply.code(401).send({ error: 'sign_in_required' });
    const route = store.get(request.params.id);
    if (!route || !canView(route, viewer)) return reply.code(404).send({ error: 'not_found' });
    if (!canDelete(route, viewer)) return reply.code(403).send({ error: 'not_owner' });
    store.delete(route.id);
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string }; Body: { reason?: unknown } }>('/community/routes/:id/reports', async (request, reply) => {
    const viewer = viewerFromRequest(request);
    if (!viewer) return reply.code(401).send({ error: 'sign_in_required' });
    const route = store.get(request.params.id);
    if (!route || !canView(route, viewer)) return reply.code(404).send({ error: 'not_found' });
    const reason = typeof request.body?.reason === 'string' ? request.body.reason.trim().slice(0, 500) : '';
    if (reason === '') return reply.code(400).send({ error: 'reason_required' });
    const outcome = addReport(route, { reporterId: viewer.userId, reason, at: new Date(deps.now()).toISOString() });
    if (outcome === 'own-route') return reply.code(409).send({ error: 'own_route' });
    if (outcome === 'recorded') store.put(route);
    return reply.code(202).send({ outcome });
  });

  /** Minimal read-only list for browsers (anonymous, so public routes only). */
  app.get('/community', async (request, reply) => {
    const viewer = viewerFromRequest(request);
    const rows = store
      .all()
      .filter((route) => canView(route, viewer))
      .map((route) => {
        const f = route.figures;
        return `<li><strong>${escapeHtml(route.title)}</strong> — ${(f.distanceM / 1000).toFixed(1)} km, ↑ ${Math.round(f.ascentM)} m, ↓ ${Math.round(f.descentM)} m, ${formatDuration(f.durationS)}, Schwierigkeit: ${f.difficulty === null ? 'nicht verfügbar' : escapeHtml(f.difficulty)}${route.synthetic ? ' <em>(Beispieldaten)</em>' : ''}</li>`;
      })
      .join('\n');
    reply.type('text/html; charset=utf-8');
    return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Geteilte Routen</title></head><body><main><h1>Geteilte Routen</h1>${rows === '' ? '<p>Noch keine geteilten Routen.</p>' : `<ul>\n${rows}\n</ul>`}</main></body></html>`;
  });
}

function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
