import { apiRoute } from '../../../../lib/http.js';
import { listSharedProblems } from '../../../../lib/service-desk.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// "Общие проблемы": open tickets of colleagues — joinable ones and the ones the
// user already joined (filter=joined shows only those).
export const GET = apiRoute(async (request, _context, user) => {
  const params = new URL(request.url).searchParams;
  const q = params.get('q') || '';
  const filter = params.get('filter') === 'joined' ? 'joined' : 'all';
  return Response.json({ tickets: await listSharedProblems(user, { q, filter }) });
});
