import { apiRoute } from '../../../../../lib/http.js';
import { readJsonBody } from '../../../../../lib/api-errors.js';
import { parseBody, parseId, ticketRatingSchema } from '../../../../../lib/validation.js';
import { rateTicket } from '../../../../../lib/service-desk.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// The author rates the solution of a resolved ticket (TicketRating).
export const PUT = apiRoute(
  async (request, context, user) => {
    const id = parseId((await context.params).id);
    const data = parseBody(ticketRatingSchema, await readJsonBody(request));
    return Response.json({ rating: await rateTicket(user, id, data) });
  },
  { mutation: true },
);
