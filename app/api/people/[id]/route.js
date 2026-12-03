import { apiRoute } from '../../../../lib/http.js';
import { ApiError } from '../../../../lib/api-errors.js';
import { getPersonProfile } from '../../../../lib/service-desk.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// A colleague's profile. Ids are short strings (cuid), anything else is "not found".
export const GET = apiRoute(async (_request, { params }, user) => {
  const { id } = await params;
  if (!/^[\w-]{1,64}$/.test(id)) throw new ApiError('Пользователь не найден.', 404);
  return Response.json(await getPersonProfile(user, id));
});
