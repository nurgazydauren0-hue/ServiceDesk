import { apiRoute } from '../../../../../lib/http.js';
import { readJsonBody } from '../../../../../lib/api-errors.js';
import { parseBody, teamPasswordSchema } from '../../../../../lib/validation.js';
import { resetTeamMemberPassword } from '../../../../../lib/service-desk.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const POST = apiRoute(
  async (request, context, user) => {
    const data = parseBody(teamPasswordSchema, await readJsonBody(request));
    return Response.json({
      user: await resetTeamMemberPassword(user, (await context.params).id, data),
    });
  },
  { mutation: true, roles: ['ADMIN'] },
);
