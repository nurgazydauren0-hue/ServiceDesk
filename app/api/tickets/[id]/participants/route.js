import { apiRoute } from '../../../../../lib/http.js';
import { parseId } from '../../../../../lib/validation.js';
import { joinTicket, leaveTicket } from '../../../../../lib/service-desk.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// "У меня тоже": join a colleague's open ticket.
export const POST = apiRoute(
  async (_request, context, user) =>
    Response.json(await joinTicket(user, parseId((await context.params).id)), { status: 201 }),
  { mutation: true },
);
export const DELETE = apiRoute(
  async (_request, context, user) => {
    await leaveTicket(user, parseId((await context.params).id));
    return new Response(null, { status: 204 });
  },
  { mutation: true },
);
