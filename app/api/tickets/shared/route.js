import { apiRoute } from '../../../../lib/http.js';
import { listSharedProblems } from '../../../../lib/service-desk.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Open tickets of colleagues that the user may join (title and category only).
export const GET = apiRoute(async (request, _context, user) => {
  const q = new URL(request.url).searchParams.get('q') || '';
  return Response.json({ tickets: await listSharedProblems(user, { q }) });
});
