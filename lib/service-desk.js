import { prisma } from './prisma.js';
import { Prisma } from '@prisma/client';
import { safeUserSelect } from './auth.js';
import { ApiError } from './api-errors.js';
import {
  ACTIVE_SUPPORT_REQUEST_STATUSES,
  OPEN_STATUSES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from './constants.js';
import {
  assertTicketAccess,
  participationOf,
  canDeleteTicket,
  canEditTicket,
  canManageTicket,
  ticketScope,
} from './policies.js';
import { buildTicketQuery } from './ticket-query.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { resetRateLimit } from './rate-limit.js';
import { buildTrend, createTrendWindow } from './trend-periods.js';

export const ticketInclude = {
  category: true,
  createdBy: { select: safeUserSelect },
  assignedTo: { select: safeUserSelect },
  _count: { select: { comments: true } },
};
const detailInclude = {
  ...ticketInclude,
  // History, newest first: who changed what and when (TicketEvent).
  events: {
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 50,
    include: { actor: { select: safeUserSelect } },
  },
  // The author's rating of the solution (TicketRating, one-to-one).
  rating: true,
  // Colleagues who joined with the same problem, shown in the ticket card.
  participants: {
    orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }],
    include: { user: { select: safeUserSelect } },
  },
  comments: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { author: { select: safeUserSelect } },
  },
};

async function transaction(operation) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: 'Serializable',
      });
    } catch (error) {
      if (error.code !== 'P2034' || attempt === 2) throw error;
    }
  }
}

/** One row of the ticket history. Always written in the same transaction as the change. */
function logEvent(db, ticketId, actorId, type, fromValue = null, toValue = null) {
  return db.ticketEvent.create({
    data: {
      ticketId,
      actorId,
      type,
      fromValue: fromValue == null ? null : String(fromValue),
      toValue: toValue == null ? null : String(toValue),
    },
  });
}

/**
 * History rows for an update. Category and assignee are stored by name as
 * they were at that moment, so later renames do not rewrite the past.
 */
async function updateEvents(db, ticket, changes) {
  const events = [];
  const changed = (key) => Object.hasOwn(changes, key) && changes[key] !== ticket[key];
  if (changed('status'))
    events.push({ type: 'STATUS_CHANGED', fromValue: ticket.status, toValue: changes.status });
  if (changed('priority'))
    events.push({ type: 'PRIORITY_CHANGED', fromValue: ticket.priority, toValue: changes.priority });
  if (changed('categoryId')) {
    const rows = await db.category.findMany({
      where: { id: { in: [ticket.categoryId, changes.categoryId] } },
      select: { id: true, name: true },
    });
    const name = (categoryId) => rows.find((row) => row.id === categoryId)?.name ?? null;
    events.push({ type: 'CATEGORY_CHANGED', fromValue: name(ticket.categoryId), toValue: name(changes.categoryId) });
  }
  if (changed('assignedToId')) {
    const ids = [ticket.assignedToId, changes.assignedToId].filter(Boolean);
    const rows = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    const name = (userId) => rows.find((row) => row.id === userId)?.name ?? null;
    events.push({ type: 'ASSIGNEE_CHANGED', fromValue: name(ticket.assignedToId), toValue: name(changes.assignedToId) });
  }
  if (changed('title') || changed('description')) events.push({ type: 'DETAILS_CHANGED' });
  return events;
}

async function freshUser(db, user) {
  const current = await db.user.findUnique({
    where: { id: user.id },
    select: safeUserSelect,
  });
  if (!current) throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
  return current;
}

async function validCategory(db, categoryId) {
  if (
    !(await db.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    }))
  )
    throw new ApiError('Выбранная категория не найдена.', 400);
}

async function validAssignee(db, assignedToId) {
  if (!assignedToId) return;
  const assignee = await db.user.findUnique({
    where: { id: assignedToId },
    select: { role: true },
  });
  if (!assignee || !['AGENT', 'ADMIN'].includes(assignee.role))
    throw new ApiError(
      'Назначить можно только исполнителя или администратора.',
      400,
    );
}

export async function listCategories() {
  return prisma.category.findMany({ orderBy: { name: 'asc' } });
}

export async function listTicketFilterUsers(user) {
  return prisma.user.findMany({
    where: user.role === 'ADMIN'
      ? {}
      : { assignedTickets: { some: ticketScope(user) } },
    select: { id: true, name: true, role: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
}

export async function listTickets(user, searchParams = new URLSearchParams()) {
  const { findMany, count, page, pageSize } = buildTicketQuery(user, searchParams);
  const [tickets, total] = await prisma.$transaction(
    async (db) => {
      const tickets = await db.ticket.findMany({
        ...findMany,
        include: ticketInclude,
      });
      const total = await db.ticket.count(count);
      return [tickets, total];
    },
    { isolationLevel: 'RepeatableRead' },
  );
  return { tickets, total, page, pageSize };
}

export async function getTicket(user, id) {
  const ticket = await prisma.ticket.findFirst({
    where: { id, ...ticketScope(user) },
    include: detailInclude,
  });
  return assertTicketAccess(user, ticket);
}

export async function createTicket(user, data) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    await validCategory(db, data.categoryId);
    return db.ticket.create({
      data: {
        ...data,
        createdById: current.id,
        // The first row of the history is written together with the ticket.
        events: { create: { actorId: current.id, type: 'CREATED' } },
      },
      include: detailInclude,
    });
  });
}

export async function updateTicket(user, id, changes) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    const ticket = assertTicketAccess(
      current,
      await db.ticket.findUnique({ where: { id }, include: { participants: participationOf(current) } }),
    );
    const keys = Object.keys(changes);
    if (current.role !== 'ADMIN') {
      const statusOnly =
        keys.length === 1 &&
        keys[0] === 'status' &&
        canManageTicket(current, ticket);
      const ownDetails =
        canEditTicket(current, ticket) &&
        keys.every((key) =>
          ['title', 'description', 'categoryId', 'priority'].includes(key),
        );
      if (!statusOnly && !ownDetails)
        throw new ApiError(
          'Изменение этой заявки недоступно. Исполнитель может изменять только статус назначенной заявки.',
          403,
        );
    }
    if (changes.categoryId) await validCategory(db, changes.categoryId);
    if (Object.hasOwn(changes, 'assignedToId'))
      await validAssignee(db, changes.assignedToId);
    const data = { ...changes };
    if (changes.status && changes.status !== ticket.status) {
      data.resolvedAt = ['RESOLVED', 'CLOSED'].includes(changes.status)
        ? ticket.resolvedAt || new Date()
        : null;
    }
    const events = await updateEvents(db, ticket, changes);
    if (events.length)
      data.events = { create: events.map((event) => ({ ...event, actorId: current.id })) };
    return db.ticket.update({ where: { id }, data, include: detailInclude });
  });
}

export async function deleteTicket(user, id) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    const ticket = assertTicketAccess(
      current,
      await db.ticket.findUnique({ where: { id }, include: { participants: participationOf(current) } }),
    );
    if (!canDeleteTicket(current, ticket))
      throw new ApiError(
        'Удалить можно только свою новую заявку до назначения исполнителя.',
        403,
      );
    await db.ticket.delete({ where: { id } });
  });
}

export async function addComment(user, id, data) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    assertTicketAccess(current, await db.ticket.findUnique({ where: { id }, include: { participants: participationOf(current) } }));
    const comment = await db.comment.create({
      data: { ...data, ticketId: id, authorId: current.id },
      include: { author: { select: safeUserSelect } },
    });
    await db.ticket.update({ where: { id }, data: { updatedAt: new Date() } });
    return comment;
  });
}

export async function listTeam(user) {
  if (user.role !== 'ADMIN')
    throw new ApiError('У вас нет доступа к команде.', 403);
  const [users, assigned, open] = await prisma.$transaction(
    async (db) => {
      const users = await db.user.findMany({
        select: safeUserSelect,
        orderBy: [{ role: 'desc' }, { name: 'asc' }],
      });
      const assigned = await db.ticket.groupBy({
        by: ['assignedToId'],
        where: { assignedToId: { not: null } },
        _count: { id: true },
      });
      const open = await db.ticket.groupBy({
        by: ['assignedToId'],
        where: { assignedToId: { not: null }, status: { in: OPEN_STATUSES } },
        _count: { id: true },
      });
      return [users, assigned, open];
    },
    { isolationLevel: 'RepeatableRead' },
  );
  const assignedMap = new Map(
    assigned.map((row) => [row.assignedToId, row._count.id]),
  );
  const openMap = new Map(open.map((row) => [row.assignedToId, row._count.id]));
  return users.map((member) => ({
    ...member,
    assignedCount: assignedMap.get(member.id) || 0,
    openAssignedCount: openMap.get(member.id) || 0,
  }));
}

export async function updateTeamMember(user, id, changes) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    if (current.role !== 'ADMIN')
      throw new ApiError('Только администратор может менять роли.', 403);
    const target = await db.user.findUnique({
      where: { id },
      select: safeUserSelect,
    });
    if (!target) throw new ApiError('Сотрудник не найден.', 404);
    if (target.role === changes.role) return target;
    if (current.id === id)
      throw new ApiError(
        'Нельзя изменить собственную роль администратора.',
        409,
      );
    if (
      target.role === 'ADMIN' &&
      (await db.user.count({ where: { role: 'ADMIN' } })) <= 1
    )
      throw new ApiError(
        'В системе должен оставаться хотя бы один администратор.',
        409,
      );
    if (
      changes.role === 'EMPLOYEE' &&
      (await db.ticket.count({
        where: { assignedToId: id, status: { in: OPEN_STATUSES } },
      })) > 0
    )
      throw new ApiError(
        'Сначала переназначьте активные заявки этого исполнителя.',
        409,
      );
    return db.user.update({
      where: { id },
      data: changes,
      select: safeUserSelect,
    });
  });
}

export async function updateProfile(user, data) {
  return transaction(async (db) => {
    const current = await db.user.findUnique({ where: { id: user.id } });
    if (!current) throw new ApiError('Войдите в аккаунт.', 401);
    const sensitiveChange =
      (data.email !== undefined && data.email !== current.email) ||
      data.newPassword !== undefined;
    if (
      sensitiveChange &&
      !(await verifyPassword(data.currentPassword || '', current.passwordHash))
    )
      throw new ApiError(
        'Для изменения email или пароля укажите текущий пароль.',
        400,
      );
    const changes = {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.email !== undefined ? { email: data.email } : {}),
      ...(data.newPassword
        ? { passwordHash: await hashPassword(data.newPassword) }
        : {}),
    };
    return db.user.update({
      where: { id: current.id },
      data: changes,
      select: safeUserSelect,
    });
  });
}

function trendScopeSql(scope) {
  if (Object.keys(scope).length === 0) return Prisma.sql`TRUE`;
  const parts = Object.keys(scope).length === 1 && Array.isArray(scope.OR) ? scope.OR : null;
  const sql = parts?.map((part) => {
    const keys = Object.keys(part);
    if (keys.length !== 1) return null;
    if (typeof part.createdById === 'string') return Prisma.sql`"createdById" = ${part.createdById}`;
    if (typeof part.assignedToId === 'string') return Prisma.sql`"assignedToId" = ${part.assignedToId}`;
    const userId = part.participants?.some?.userId;
    if (typeof userId === 'string' && Object.keys(part.participants).length === 1 &&
        Object.keys(part.participants.some).length === 1)
      return Prisma.sql`EXISTS (SELECT 1 FROM "TicketParticipant" p WHERE p."ticketId" = "Ticket"."id" AND p."userId" = ${userId})`;
    return null;
  });
  if (sql?.length && sql.every(Boolean)) return Prisma.sql`(${Prisma.join(sql, ' OR ')})`;
  // A changed access policy must never silently become an unrestricted query.
  throw new Error('Unsupported ticket access scope for trend aggregation.');
}

async function groupedTrend(db, field, scope, window) {
  const column = field === 'createdAt' ? Prisma.sql`"createdAt"` : Prisma.sql`"resolvedAt"`;
  const start = Prisma.sql`(${window.start}::timestamptz AT TIME ZONE 'UTC')`;
  const end = Prisma.sql`(${window.end}::timestamptz AT TIME ZONE 'UTC')`;
  const bucket = window.granularity === 'hour'
    ? Prisma.sql`date_bin(INTERVAL '1 hour', ${column}, ${start})`
    : Prisma.sql`date_trunc(${window.granularity}, ${column} + INTERVAL '5 hours') - INTERVAL '5 hours'`;
  return db.$queryRaw(Prisma.sql`
    SELECT ${bucket} AS "date", COUNT(*)::int AS "count"
    FROM "Ticket"
    WHERE ${trendScopeSql(scope)} AND ${column} >= ${start} AND ${column} < ${end}
    GROUP BY 1
    ORDER BY 1
  `);
}

// Without an explicit period the chart starts with the shortest window that has activity.
const AUTO_TREND_PERIODS = ['14d', 'month', 'year'];

// Work that needs a decision now: unassigned or urgent tickets for an administrator,
// the agent's own open queue for an agent. Employees do not get this block.
async function getAttention(user) {
  if (!['ADMIN', 'AGENT'].includes(user.role)) return null;
  const open = { status: { in: OPEN_STATUSES } };
  const own = user.role === 'ADMIN' ? {} : { assignedToId: user.id };
  const primaryWhere = user.role === 'ADMIN'
    ? { ...open, assignedToId: null }
    : { ...open, ...own };
  const order = [{ priority: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }];
  const LIMIT = 5;
  const [primary, urgent, waiting, firstTickets, urgentAssigned] = await Promise.all([
    prisma.ticket.count({ where: primaryWhere }),
    prisma.ticket.count({ where: { ...open, ...own, priority: 'URGENT' } }),
    prisma.ticket.count({ where: { ...own, status: 'WAITING' } }),
    // Unassigned tickets come first for an administrator: they are the ones nobody owns yet.
    prisma.ticket.findMany({ where: primaryWhere, orderBy: order, take: LIMIT, include: ticketInclude }),
    user.role === 'ADMIN'
      ? prisma.ticket.findMany({
          where: { ...open, priority: 'URGENT', assignedToId: { not: null } },
          orderBy: order,
          take: LIMIT,
          include: ticketInclude,
        })
      : [],
  ]);
  const tickets = [...firstTickets, ...urgentAssigned].slice(0, LIMIT);
  // Administrator also sees the support center queue (SupportRequest) right on the dashboard.
  const supportRequests = user.role === 'ADMIN'
    ? await prisma.supportRequest.count({ where: { status: { in: ACTIVE_SUPPORT_REQUEST_STATUSES } } })
    : null;
  return { primary, urgent, waiting, tickets, ...(supportRequests === null ? {} : { supportRequests }) };
}

const supportRequestInclude = {
  ticket: {
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      createdById: true,
      assignedTo: { select: safeUserSelect },
    },
  },
  author: { select: safeUserSelect },
  handledBy: { select: safeUserSelect },
};
const supportRequestOrder = [{ createdAt: 'desc' }, { id: 'desc' }];

/** Sends a ticket to the support center as a complaint, question or quality claim. */
export async function createSupportRequest(user, ticketId, data) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    assertTicketAccess(current, await db.ticket.findUnique({ where: { id: ticketId }, include: { participants: participationOf(current) } }));
    // One active request per ticket and author: the next one waits for an answer.
    const active = await db.supportRequest.findFirst({
      where: { ticketId, authorId: current.id, status: { in: ACTIVE_SUPPORT_REQUEST_STATUSES } },
      select: { id: true },
    });
    if (active)
      throw new ApiError(
        'По этой заявке у вас уже есть открытое обращение в центр поддержки. Дождитесь ответа.',
        409,
      );
    const created = await db.supportRequest.create({
      data: { ...data, ticketId, authorId: current.id },
      include: supportRequestInclude,
    });
    await logEvent(db, ticketId, current.id, 'SUPPORT_REQUESTED', null, data.type);
    return created;
  });
}

/** Requests of one ticket: an administrator sees all, everyone else only their own. */
export async function listTicketSupportRequests(user, ticketId) {
  const current = await freshUser(prisma, user);
  await getTicket(current, ticketId);
  return prisma.supportRequest.findMany({
    where: { ticketId, ...(current.role === 'ADMIN' ? {} : { authorId: current.id }) },
    include: supportRequestInclude,
    orderBy: supportRequestOrder,
  });
}

/** Administrator takes a request into review or resolves it with an answer. */
export async function updateSupportRequest(user, id, changes) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    if (current.role !== 'ADMIN')
      throw new ApiError('Обращения в центр поддержки обрабатывает администратор.', 403);
    const existing = await db.supportRequest.findUnique({ where: { id } });
    if (!existing) throw new ApiError('Обращение не найдено.', 404);
    const data = { status: changes.status, handledById: current.id };
    if (changes.response !== undefined) data.response = changes.response || null;
    data.resolvedAt = changes.status === 'RESOLVED' ? existing.resolvedAt || new Date() : null;
    return db.supportRequest.update({ where: { id }, data, include: supportRequestInclude });
  });
}

/**
 * Support center: everything here comes from the SupportRequest table.
 * An administrator handles all requests; everyone else sees their own
 * and the tickets they may send to the support center.
 */
export async function getSupportCenter(user) {
  const current = await freshUser(prisma, user);
  if (current.role === 'ADMIN') {
    const [active, resolved, byStatus] = await prisma.$transaction(
      async (db) => [
        await db.supportRequest.findMany({
          where: { status: { in: ACTIVE_SUPPORT_REQUEST_STATUSES } },
          include: supportRequestInclude,
          // Oldest first: whoever wrote earlier gets an answer earlier.
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 100,
        }),
        await db.supportRequest.findMany({
          where: { status: 'RESOLVED' },
          include: supportRequestInclude,
          orderBy: [{ resolvedAt: 'desc' }, { id: 'desc' }],
          take: 100,
        }),
        await db.supportRequest.groupBy({ by: ['status'], _count: { id: true } }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const count = (status) => byStatus.find((row) => row.status === status)?._count.id || 0;
    // One counter per tab on the page, so a counter and its tab always show the same number.
    return {
      role: 'ADMIN',
      kpis: {
        total: byStatus.reduce((sum, row) => sum + row._count.id, 0),
        active: count('OPEN') + count('IN_REVIEW'),
        open: count('OPEN'),
        inReview: count('IN_REVIEW'),
        resolved: count('RESOLVED'),
      },
      active,
      resolved,
    };
  }
  const [mine, tickets] = await Promise.all([
    prisma.supportRequest.findMany({
      where: { authorId: current.id },
      include: supportRequestInclude,
      orderBy: supportRequestOrder,
      take: 50,
    }),
    // Tickets this user may send to the support center: the same scope as the ticket list.
    prisma.ticket.findMany({
      where: ticketScope(current),
      select: { id: true, title: true, status: true },
      orderBy: { id: 'desc' },
      take: 100,
    }),
  ]);
  const active = mine.filter((item) => ACTIVE_SUPPORT_REQUEST_STATUSES.includes(item.status)).length;
  return {
    role: current.role,
    kpis: { active, resolved: mine.length - active },
    mine,
    tickets,
  };
}

/** Employee: what is waiting for their action — tickets in WAITING and their support requests. */
async function getMyActions(user) {
  if (user.role !== 'EMPLOYEE') return null;
  const own = { createdById: user.id, status: 'WAITING' };
  const [waiting, tickets, activeRequests, answered] = await Promise.all([
    prisma.ticket.count({ where: own }),
    prisma.ticket.findMany({
      where: own,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 5,
      include: ticketInclude,
    }),
    prisma.supportRequest.count({
      where: { authorId: user.id, status: { in: ACTIVE_SUPPORT_REQUEST_STATUSES } },
    }),
    prisma.supportRequest.count({
      where: { authorId: user.id, status: 'RESOLVED', resolvedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
    }),
  ]);
  return { waiting, tickets, activeRequests, answered };
}

export async function getDashboard(user, options = {}) {
  const [dashboard, attention, myActions] = await Promise.all([
    getDashboardSnapshot(user, options),
    getAttention(user),
    getMyActions(user),
  ]);
  return {
    ...dashboard,
    ...(attention ? { attention } : {}),
    ...(myActions ? { myActions } : {}),
  };
}

async function getDashboardSnapshot(user, { period = '14d', autoPeriod = false, now = new Date(), startDate, endDate } = {}) {
  const scope = ticketScope(user);
  const candidates = autoPeriod ? AUTO_TREND_PERIODS : [period];
  let window = createTrendWindow(candidates[0], now, { startDate, endDate });
  const [byStatus, byPriority, recentTickets, createdTrend, resolvedTrend] =
    await prisma.$transaction(
      async (db) => {
        const byStatus = await db.ticket.groupBy({
          by: ['status'],
          where: scope,
          _count: { id: true },
        });
        const byPriority = await db.ticket.groupBy({
          by: ['priority'],
          where: scope,
          _count: { id: true },
        });
        const recentTickets = await db.ticket.findMany({
          where: scope,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 6,
          include: ticketInclude,
        });
        if (candidates.length > 1) {
          // One lookup of the latest activity picks the window instead of probing each period.
          const [{ latest } = {}] = await db.$queryRaw(Prisma.sql`
            SELECT GREATEST(MAX("createdAt"), MAX("resolvedAt")) AS "latest"
            FROM "Ticket" WHERE ${trendScopeSql(scope)}
          `);
          const latestTime = latest ? new Date(latest).getTime() : null;
          const fitting = latestTime === null ? null : candidates
            .map((candidate) => createTrendWindow(candidate, now))
            .find((candidate) => latestTime >= candidate.start.getTime());
          if (fitting) window = fitting;
        }
        const createdTrend = await groupedTrend(db, 'createdAt', scope, window);
        const resolvedTrend = await groupedTrend(db, 'resolvedAt', scope, window);
        return [byStatus, byPriority, recentTickets, createdTrend, resolvedTrend];
      },
      { isolationLevel: 'RepeatableRead' },
    );
  const statuses = TICKET_STATUSES.map((status) => ({
    status,
    count: byStatus.find((row) => row.status === status)?._count.id || 0,
  }));
  const priorities = TICKET_PRIORITIES.map((priority) => ({
    priority,
    count: byPriority.find((row) => row.priority === priority)?._count.id || 0,
  }));
  const count = Object.fromEntries(
    statuses.map((row) => [row.status, row.count]),
  );
  const trend = buildTrend(window, createdTrend, resolvedTrend);
  return {
    counts: {
      total: statuses.reduce((sum, row) => sum + row.count, 0),
      new: count.NEW,
      inProgress: count.IN_PROGRESS,
      waiting: count.WAITING,
      resolved: count.RESOLVED,
      closed: count.CLOSED,
      open: count.NEW + count.IN_PROGRESS + count.WAITING,
    },
    statuses,
    priorities,
    trend,
    trendPeriod: window.period,
    trendGranularity: window.granularity,
    trendStart: window.start.toISOString(),
    trendEnd: window.end.toISOString(),
    ...(window.period === 'custom' ? { trendStartDate: window.startDate, trendEndDate: window.endDate } : {}),
    timeZone: window.timeZone,
    recentTickets,
  };
}

const RESOLUTION_HOURS = Prisma.sql`GREATEST(0, EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt"))) / 3600`;

export async function getReports(user, options = {}) {
  if (user.role !== 'ADMIN')
    throw new ApiError('Отчёты доступны только администратору.', 403);
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - 30 * 86_400_000);
  // Independent read-only aggregates run in parallel to keep the page responsive.
  const [dashboard, team, overall, byAgent, byCategory, openByCategory, categories, unassigned, resolvedRecently, people, ratings, ratingsByAgent, ratingsByScore] =
    await Promise.all([
      getDashboardSnapshot(user, options),
      listTeam(user),
      prisma.$queryRaw`
        SELECT COUNT(*)::int AS "count", AVG(${RESOLUTION_HOURS})::float8 AS "hours"
        FROM "Ticket" WHERE "resolvedAt" IS NOT NULL`,
      prisma.$queryRaw`
        SELECT "assignedToId", COUNT(*)::int AS "count", AVG(${RESOLUTION_HOURS})::float8 AS "hours"
        FROM "Ticket" WHERE "resolvedAt" IS NOT NULL AND "assignedToId" IS NOT NULL
        GROUP BY "assignedToId"`,
      prisma.ticket.groupBy({ by: ['categoryId'], _count: { id: true } }),
      prisma.ticket.groupBy({
        by: ['categoryId'],
        where: { status: { in: OPEN_STATUSES } },
        _count: { id: true },
      }),
      listCategories(),
      prisma.ticket.count({ where: { status: { in: OPEN_STATUSES }, assignedToId: null } }),
      prisma.ticket.count({ where: { resolvedAt: { gte: since, lte: now } } }),
      getPeopleReport(),
      prisma.$queryRaw`
        SELECT COUNT(*)::int AS "count", AVG("score")::float8 AS "average"
        FROM "TicketRating"`,
      // Average rating of each assignee: TicketRating joined with Ticket.
      prisma.$queryRaw`
        SELECT t."assignedToId", COUNT(*)::int AS "count", AVG(r."score")::float8 AS "average"
        FROM "TicketRating" r
        JOIN "Ticket" t ON t."id" = r."ticketId"
        WHERE t."assignedToId" IS NOT NULL
        GROUP BY t."assignedToId"`,
      prisma.$queryRaw`
        SELECT "score"::int AS "score", COUNT(*)::int AS "count"
        FROM "TicketRating" GROUP BY "score"`,
    ]);
  const resolvedByAgent = new Map(byAgent.map((row) => [row.assignedToId, row]));
  const ratingByAgent = new Map(ratingsByAgent.map((row) => [row.assignedToId, row]));
  const agents = team
    .filter((member) => ['AGENT', 'ADMIN'].includes(member.role) || member.assignedCount > 0)
    .map((member) => ({
      ...member,
      resolvedCount: resolvedByAgent.get(member.id)?.count || 0,
      resolutionHours: resolvedByAgent.get(member.id)?.hours ?? null,
      ratingAverage: ratingByAgent.get(member.id)?.average ?? null,
      ratingCount: ratingByAgent.get(member.id)?.count || 0,
    }));
  const totalByCategory = new Map(byCategory.map((row) => [row.categoryId, row._count.id]));
  const openByCategoryMap = new Map(openByCategory.map((row) => [row.categoryId, row._count.id]));
  return {
    ...dashboard,
    agents,
    people,
    resolutionHours: overall[0]?.hours ?? null,
    resolvedTotal: overall[0]?.count || 0,
    ratingAverage: ratings[0]?.average ?? null,
    ratingCount: ratings[0]?.count || 0,
    // 5 stars first, every score present even without ratings.
    ratingDistribution: [5, 4, 3, 2, 1].map((score) => ({
      score,
      count: ratingsByScore.find((row) => row.score === score)?.count || 0,
    })),
    unassignedOpen: unassigned,
    resolvedLast30Days: resolvedRecently,
    categories: categories
      .map((category) => ({
        id: category.id,
        name: category.name,
        total: totalByCategory.get(category.id) || 0,
        open: openByCategoryMap.get(category.id) || 0,
      }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
  };
}

/**
 * Per-person report: every account with the tickets they created, how many of
 * those are resolved, the colleagues' tickets they joined and what they resolved
 * as an assignee.
 */
async function getPeopleReport() {
  return prisma.$queryRaw`
    SELECT u."id", u."name", u."role",
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE t."createdById" = u."id") AS "created",
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE t."createdById" = u."id"
         AND t."status" IN ('NEW', 'IN_PROGRESS', 'WAITING')) AS "open",
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE t."createdById" = u."id" AND t."resolvedAt" IS NOT NULL) AS "resolved",
      (SELECT COUNT(*)::int FROM "TicketParticipant" p WHERE p."userId" = u."id") AS "joined",
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE t."assignedToId" = u."id" AND t."resolvedAt" IS NOT NULL) AS "resolvedAsAssignee"
    FROM "User" u
    ORDER BY "created" DESC, u."name" ASC`;
}

const RATEABLE_STATUSES = ['RESOLVED', 'CLOSED'];

/**
 * The author rates the solution of a resolved ticket from 1 to 5. One rating
 * per ticket (the primary key is the ticket id); rating again replaces it.
 */
export async function rateTicket(user, id, { score, comment = '' }) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    const ticket = assertTicketAccess(
      current,
      await db.ticket.findUnique({
        where: { id },
        include: { participants: participationOf(current), rating: true },
      }),
    );
    if (ticket.createdById !== current.id)
      throw new ApiError('Оценить решение может только автор заявки.', 403);
    if (!RATEABLE_STATUSES.includes(ticket.status))
      throw new ApiError('Оценить можно только решённую или закрытую заявку.', 409);
    const text = comment || null;
    if (ticket.rating && ticket.rating.score === score && ticket.rating.comment === text)
      return ticket.rating;
    const rating = await db.ticketRating.upsert({
      where: { ticketId: id },
      create: { ticketId: id, score, comment: text },
      update: { score, comment: text },
    });
    await logEvent(db, id, current.id, 'RATED', ticket.rating?.score ?? null, score);
    // The assignee sees the new rating in notifications.
    await db.ticket.update({ where: { id }, data: { updatedAt: new Date() } });
    return rating;
  });
}

const OPEN_FOR_JOIN = { status: { in: OPEN_STATUSES } };

/** "У меня тоже": a colleague with the same problem joins someone else's open ticket. */
export async function joinTicket(user, id) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    const ticket = await db.ticket.findUnique({
      where: { id },
      include: { participants: participationOf(current) },
    });
    if (!ticket) throw new ApiError('Заявка не найдена.', 404);
    if (ticket.createdById === current.id)
      throw new ApiError('Это ваша заявка — присоединяться к ней не нужно.', 409);
    if (!OPEN_STATUSES.includes(ticket.status))
      throw new ApiError('Присоединиться можно только к открытой заявке.', 409);
    if (ticket.participants.length)
      throw new ApiError('Вы уже присоединились к этой заявке.', 409);
    let commonProblemId = ticket.commonProblemId;
    if (!commonProblemId) {
      const commonProblem = await db.commonProblem.create({
        data: {
          title: ticket.title,
          description: ticket.description,
          categoryId: ticket.categoryId,
          createdById: ticket.createdById,
        },
        select: { id: true },
      });
      commonProblemId = commonProblem.id;
    }
    const participant = await db.ticketParticipant.create({
      data: { ticketId: id, userId: current.id },
      select: { ticketId: true, userId: true, joinedAt: true },
    });
    await logEvent(db, id, current.id, 'PARTICIPANT_JOINED');
    // The author and the assignee see in notifications that the ticket changed.
    await db.ticket.update({ where: { id }, data: { commonProblemId, updatedAt: new Date() } });
    return { ...participant, commonProblemId };
  });
}

export async function leaveTicket(user, id) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    const { count } = await db.ticketParticipant.deleteMany({ where: { ticketId: id, userId: current.id } });
    if (!count) throw new ApiError('Вы не участвуете в этой заявке.', 404);
    await logEvent(db, id, current.id, 'PARTICIPANT_LEFT');
  });
}

const personSelect = { id: true, name: true, role: true };

/**
 * Open tickets of colleagues the user may join ("Общие проблемы"). Before joining
 * only the title, category, status, author and who already joined are shown —
 * not the description or the conversation. Tickets the user already joined stay
 * in the list marked as joined, so everybody sees who has the same problem.
 */
export async function listSharedProblems(user, { q = '', filter = 'all', authorId = null } = {}) {
  const current = await freshUser(prisma, user);
  const text = q.trim().slice(0, 100);
  if (authorId === current.id) return [];
  const tickets = await prisma.ticket.findMany({
    where: {
      AND: [
        OPEN_FOR_JOIN,
        { createdById: authorId || { not: current.id } },
        ...(current.role === 'AGENT' ? [{ OR: [{ assignedToId: null }, { assignedToId: { not: current.id } }] }] : []),
        ...(text ? [{ title: { contains: text, mode: 'insensitive' } }] : []),
        ...(filter === 'joined' ? [{ participants: { some: { userId: current.id } } }] : []),
      ],
    },
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      createdAt: true,
      category: { select: { id: true, name: true } },
      commonProblem: { select: { id: true, title: true } },
      createdBy: { select: personSelect },
      participants: {
        orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }],
        take: 5,
        select: { joinedAt: true, user: { select: personSelect } },
      },
      _count: { select: { participants: true } },
    },
    orderBy: [{ participants: { _count: 'desc' } }, { createdAt: 'desc' }, { id: 'desc' }],
    take: 30,
  });
  const mine = new Set(
    (
      await prisma.ticketParticipant.findMany({
        where: { userId: current.id, ticketId: { in: tickets.map((ticket) => ticket.id) } },
        select: { ticketId: true },
      })
    ).map((row) => row.ticketId),
  );
  return tickets.map(({ _count, createdBy, participants, ...ticket }) => ({
    ...ticket,
    author: createdBy,
    joined: mine.has(ticket.id),
    participantCount: _count.participants,
    participants: participants.map((row) => ({ ...row.user, joinedAt: row.joinedAt })),
  }));
}

/** Statistics of one person, the same for their own profile and for colleagues. */
async function personStats(db, person) {
  const mine = { createdById: person.id };
  const [created, open, resolved, avg, joined, assignedOpen, assignedResolved, rating] = [
    await db.ticket.count({ where: mine }),
    await db.ticket.count({ where: { ...mine, status: { in: OPEN_STATUSES } } }),
    await db.ticket.count({ where: { ...mine, resolvedAt: { not: null } } }),
    await db.$queryRaw`
      SELECT AVG(${RESOLUTION_HOURS})::float8 AS "hours"
      FROM "Ticket" WHERE "createdById" = ${person.id} AND "resolvedAt" IS NOT NULL`,
    await db.ticketParticipant.count({ where: { userId: person.id } }),
    await db.ticket.count({ where: { assignedToId: person.id, status: { in: OPEN_STATUSES } } }),
    await db.ticket.count({ where: { assignedToId: person.id, resolvedAt: { not: null } } }),
    await db.$queryRaw`
      SELECT COUNT(*)::int AS "count", AVG(r."score")::float8 AS "average"
      FROM "TicketRating" r JOIN "Ticket" t ON t."id" = r."ticketId"
      WHERE t."assignedToId" = ${person.id}`,
  ];
  return {
    created,
    open,
    resolved,
    resolutionHours: avg[0]?.hours ?? null,
    joined,
    ...(person.role === 'EMPLOYEE'
      ? {}
      : {
          assignedOpen,
          assignedResolved,
          ratingAverage: rating[0]?.average ?? null,
          ratingCount: rating[0]?.count || 0,
        }),
  };
}

/** Profile page: the person's own data, statistics and tickets. */
export async function getProfileOverview(user) {
  const current = await freshUser(prisma, user);
  const [stats, myTickets, joinedRows] = await prisma.$transaction(
    async (db) => [
      await personStats(db, current),
      await db.ticket.findMany({
        where: { createdById: current.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 8,
        include: ticketInclude,
      }),
      await db.ticketParticipant.findMany({
        where: { userId: current.id },
        orderBy: [{ joinedAt: 'desc' }, { ticketId: 'desc' }],
        take: 8,
        include: { ticket: { include: ticketInclude } },
      }),
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  return {
    stats,
    myTickets,
    joinedTickets: joinedRows.map((row) => ({ ...row.ticket, joinedAt: row.joinedAt })),
  };
}

/**
 * A colleague's profile: name, role, statistics, their tickets the viewer may
 * read (same rights as the ticket list) and their open problems the viewer may
 * join. The email is shown to an administrator only.
 */
export async function getPersonProfile(user, personId) {
  const current = await freshUser(prisma, user);
  const person = await prisma.user.findUnique({
    where: { id: personId },
    select: { ...personSelect, email: true, createdAt: true },
  });
  if (!person) throw new ApiError('Пользователь не найден.', 404);
  const [stats, tickets] = await prisma.$transaction(
    async (db) => [
      await personStats(db, person),
      await db.ticket.findMany({
        where: { AND: [ticketScope(current), { createdById: person.id }] },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 10,
        include: ticketInclude,
      }),
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  const shared = await listSharedProblems(current, { authorId: person.id });
  const { email, ...visible } = person;
  return {
    person: current.role === 'ADMIN' || current.id === person.id ? person : visible,
    self: current.id === person.id,
    stats,
    tickets,
    // Joinable problems that the viewer cannot read yet (readable ones are in `tickets`).
    shared: shared.filter((ticket) => !tickets.some((item) => item.id === ticket.id)),
  };
}

export async function listCategoriesWithUsage() {
  const categories = await prisma.category.findMany({
    orderBy: { name: 'asc' },
    include: { _count: { select: { tickets: true } } },
  });
  return categories.map(({ _count, ...category }) => ({
    ...category,
    ticketCount: _count.tickets,
  }));
}

export async function createTeamMember(user, data) {
  return transaction(async (db) => {
    const current = await freshUser(db, user);
    if (current.role !== 'ADMIN')
      throw new ApiError('Только администратор может добавлять сотрудников.', 403);
    if (await db.user.findUnique({ where: { email: data.email }, select: { id: true } }))
      throw new ApiError('Пользователь с таким email уже существует.', 409);
    return db.user.create({
      data: {
        name: data.name,
        email: data.email,
        role: data.role,
        passwordHash: await hashPassword(data.password),
      },
      select: safeUserSelect,
    });
  });
}

/**
 * Administrator sets a temporary password for a colleague who forgot theirs.
 * Own password is changed in the profile, where the current password is checked.
 */
export async function resetTeamMemberPassword(user, id, { password }) {
  const target = await transaction(async (db) => {
    const current = await freshUser(db, user);
    if (current.role !== 'ADMIN')
      throw new ApiError('Только администратор может сбрасывать пароли.', 403);
    if (current.id === id)
      throw new ApiError('Свой пароль меняйте в профиле.', 409);
    const found = await db.user.findUnique({ where: { id }, select: safeUserSelect });
    if (!found) throw new ApiError('Сотрудник не найден.', 404);
    await db.user.update({ where: { id }, data: { passwordHash: await hashPassword(password) } });
    return found;
  });
  // A locked-out colleague can sign in with the new password right away.
  await resetRateLimit('login', target.email);
  return target;
}

export async function listTicketsForExport(user) {
  if (user.role !== 'ADMIN')
    throw new ApiError('Выгрузка доступна только администратору.', 403);
  return prisma.ticket.findMany({
    orderBy: { id: 'asc' },
    include: {
      category: { select: { name: true } },
      createdBy: { select: { name: true, email: true } },
      assignedTo: { select: { name: true } },
      _count: { select: { comments: true } },
    },
  });
}
