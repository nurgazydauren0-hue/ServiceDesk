import { ticketScope } from './policies.js';
import { parseTicketFilters } from './validation.js';

function ticketOrder(sort) {
  if (sort === 'oldest') return [{ createdAt: 'asc' }, { id: 'asc' }];
  if (sort === 'priority' || sort === 'priority_desc')
    return [{ priority: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }];
  if (sort === 'updated') return [{ updatedAt: 'desc' }, { id: 'desc' }];
  if (sort === 'newest') return [{ createdAt: 'desc' }, { id: 'desc' }];

  const [column, direction] = sort.split('_');
  const relations = { category: 'category', assignee: 'assignedTo', author: 'createdBy' };
  const field = relations[column]
    ? { [relations[column]]: { name: direction } }
    : { [column]: direction };
  return [field, { id: direction }];
}

function ticketNumber(text) {
  const match = /^(?:#|sd-?)?(\d{1,10})$/i.exec(text);
  const value = match ? Number(match[1]) : 0;
  return value >= 1 && value <= 2147483647 ? value : null;
}

export function buildTicketQuery(user, searchParams = new URLSearchParams()) {
  const { q, status, statusGroup, priority, categoryId, assigneeRole, assignedToId, favoriteIds, sort, mine, page, pageSize } =
    parseTicketFilters(searchParams);
  const where = {
    AND: [
      ticketScope(user),
      ...(mine === '1' ? [{ createdById: user.id }] : []),
    ],
  };
  if (q)
    where.AND.push({
      OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        // A ticket number as shown in the UI: "42", "#42", "SD-0042" or "sd42".
        ...(ticketNumber(q) ? [{ id: ticketNumber(q) }] : []),
      ],
    });
  if (status) where.AND.push({ status });
  if (statusGroup === 'resolved')
    where.AND.push({ status: { in: ['RESOLVED', 'CLOSED'] } });
  if (statusGroup === 'open')
    where.AND.push({ status: { in: ['NEW', 'IN_PROGRESS', 'WAITING'] } });
  if (priority) where.AND.push({ priority });
  if (categoryId) where.AND.push({ categoryId });
  if (assigneeRole) where.AND.push({ assignedTo: { is: { role: assigneeRole } } });
  // "none" selects tickets that still wait for an assignee.
  if (assignedToId) where.AND.push({ assignedToId: assignedToId === 'none' ? null : assignedToId });
  if (favoriteIds !== undefined) where.AND.push({ id: { in: favoriteIds } });

  return {
    page,
    pageSize,
    findMany: {
      where,
      orderBy: ticketOrder(sort),
      skip: (page - 1) * pageSize,
      take: pageSize,
    },
    // Use the same authorized predicate for rows and total, before pagination.
    count: { where },
  };
}
