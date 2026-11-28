import type { FastifyRequest } from 'fastify';
import type { Viewer } from '@wander/community';

/**
 * SEAM (private-access): until private-access lands, the caller's identity is
 * read from stub headers and NOT verified. Replace this one function with the
 * session lookup from private-access; routes only depend on its return value.
 *
 *   x-wander-user:  user id (absent = anonymous)
 *   x-wander-teams: comma-separated team ids
 */
export function viewerFromRequest(request: FastifyRequest): Viewer | null {
  const user = request.headers['x-wander-user'];
  if (typeof user !== 'string' || user.trim() === '') return null;
  const teams = request.headers['x-wander-teams'];
  const teamIds = typeof teams === 'string' ? teams.split(',').map((t) => t.trim()).filter(Boolean) : [];
  return { userId: user.trim(), teamIds };
}
