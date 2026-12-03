import { ApiError } from './api-errors.js';

// A colleague who joined a ticket ("У меня тоже") reads it like its author.
const joinedBy = (user) => ({ participants: { some: { userId: user.id } } });

export function ticketScope(user) {
  if (user.role === 'ADMIN') return {};
  if (user.role === 'AGENT')
    return { OR: [{ assignedToId: user.id }, { createdById: user.id }, joinedBy(user)] };
  return { OR: [{ createdById: user.id }, joinedBy(user)] };
}

/** Prisma select/include fragment: only the current user's participation row. */
export const participationOf = (user) => ({
  where: { userId: user.id },
  select: { userId: true },
});

export function isParticipant(user, ticket) {
  return !!ticket.participants?.some((row) => row.userId === user.id);
}

export function canReadTicket(user, ticket) {
  return (
    user.role === 'ADMIN' ||
    ticket.createdById === user.id ||
    (user.role === 'AGENT' && ticket.assignedToId === user.id) ||
    isParticipant(user, ticket)
  );
}

export function canEditTicket(user, ticket) {
  return (
    user.role === 'ADMIN' ||
    (ticket.createdById === user.id &&
      ticket.status === 'NEW' &&
      ticket.assignedToId === null)
  );
}

export const canDeleteTicket = canEditTicket;
export function canManageTicket(user, ticket) {
  return (
    user.role === 'ADMIN' ||
    (user.role === 'AGENT' && ticket.assignedToId === user.id)
  );
}

export function assertTicketAccess(user, ticket) {
  if (!ticket || !canReadTicket(user, ticket))
    throw new ApiError('Заявка не найдена.', 404);
  return ticket;
}
