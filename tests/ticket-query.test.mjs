import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTicketQuery } from '../lib/ticket-query.js';

const employee = { id: 'employee-1', role: 'EMPLOYEE' };
const agent = { id: 'agent-1', role: 'AGENT' };
const admin = { id: 'admin-1', role: 'ADMIN' };
const query = (user, values = {}) => buildTicketQuery(user, new URLSearchParams(values));

test('избранные ID ограничивают доступную область до подсчёта и пагинации', () => {
  const result = query(agent, { favoriteIds: '42,43,42', page: '2', pageSize: '1' });
  assert.deepEqual(result.findMany.where.AND[0], {
    OR: [{ assignedToId: agent.id }, { createdById: agent.id }, { participants: { some: { userId: agent.id } } }],
  });
  assert.deepEqual(result.findMany.where.AND.at(-1), { id: { in: [42, 43] } });
  assert.equal(result.count.where, result.findMany.where);
  assert.equal(result.findMany.skip, 1);
  assert.deepEqual(query(admin, { favoriteIds: '' }).findMany.where.AND.at(-1), { id: { in: [] } });
  assert.deepEqual(query(admin).findMany.where.AND, [{}]);
  for (const value of ['0', '-1', '1,foo', '2147483648', Array.from({ length: 101 }, (_, i) => i + 1).join(',')])
    assert.throws(() => query(admin, { favoriteIds: value }), (error) => error.status === 400);
});

test('сортировки столбцов работают на сервере до пагинации и имеют стабильный ID', () => {
  const fields = {
    title: 'title', category: 'category', priority: 'priority',
    status: 'status', assignee: 'assignedTo', author: 'createdBy',
  };
  for (const [column, field] of Object.entries(fields)) {
    for (const direction of ['asc', 'desc']) {
      const { findMany, count, page, pageSize } = query(admin, {
        sort: `${column}_${direction}`, page: '3', pageSize: '7',
      });
      const expected = ['category', 'assignee', 'author'].includes(column)
        ? { [field]: { name: direction } }
        : { [field]: direction };
      assert.deepEqual(findMany.orderBy[0], expected);
      assert.deepEqual(findMany.orderBy.at(-1), { id: direction });
      assert.equal(findMany.skip, 14);
      assert.equal(findMany.take, 7);
      assert.equal(page, 3);
      assert.equal(pageSize, 7);
      assert.equal(count.where, findMany.where);
      assert.equal('skip' in count, false);
      assert.equal('take' in count, false);
    }
  }
});

test('прежние сортировки сохраняют смысл и получают ID для одинаковых приоритетов', () => {
  for (const [sort, orderBy] of [
    ['newest', [{ createdAt: 'desc' }, { id: 'desc' }]],
    ['oldest', [{ createdAt: 'asc' }, { id: 'asc' }]],
    ['updated', [{ updatedAt: 'desc' }, { id: 'desc' }]],
    ['priority', [{ priority: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]],
  ]) assert.deepEqual(query(admin, { sort }).findMany.orderBy, orderBy);
  assert.deepEqual(query(admin, { sort: 'priority_desc' }), query(admin, { sort: 'priority' }));
});

test('права, свои заявки и фильтры столбцов одинаковы для строк и общего количества', () => {
  for (const user of [admin, agent, employee]) {
    const { findMany, count } = query(user, {
      mine: '1', categoryId: 'category-1', priority: 'HIGH', assigneeRole: 'AGENT',
      status: 'CLOSED', statusGroup: 'resolved', q: ' #42 ',
    });
    const scope = user.role === 'ADMIN' ? {} : user.role === 'AGENT'
      ? { OR: [{ assignedToId: user.id }, { createdById: user.id }, { participants: { some: { userId: user.id } } }] }
      : { OR: [{ createdById: user.id }, { participants: { some: { userId: user.id } } }] };
    assert.deepEqual(findMany.where.AND, [
      scope,
      { createdById: user.id },
      { OR: [
        { title: { contains: '#42', mode: 'insensitive' } },
        { description: { contains: '#42', mode: 'insensitive' } },
        { id: 42 },
      ] },
      { status: 'CLOSED' },
      { status: { in: ['RESOLVED', 'CLOSED'] } },
      { priority: 'HIGH' },
      { categoryId: 'category-1' },
      { assignedTo: { is: { role: 'AGENT' } } },
    ]);
    assert.equal(findMany.where, count.where);
  }
});

test('группа решённых не ослабляет точный статус и не подменяет область доступа', () => {
  const resolved = query(employee, { statusGroup: 'resolved' }).findMany.where;
  assert.deepEqual(resolved, { AND: [
    { OR: [{ createdById: employee.id }, { participants: { some: { userId: employee.id } } }] }, { status: { in: ['RESOLVED', 'CLOSED'] } },
  ] });
  const contradictory = query(agent, { status: 'NEW', statusGroup: 'resolved' }).findMany.where;
  assert.ok(contradictory.AND.some((condition) => condition.status === 'NEW'));
  assert.ok(contradictory.AND.some((condition) => condition.status?.in?.includes('RESOLVED')));
  assert.deepEqual(contradictory.AND[0], { OR: [{ assignedToId: agent.id }, { createdById: agent.id }, { participants: { some: { userId: agent.id } } }] });
});

test('выбранный исполнитель сужает доступные заявки вместе с ролью до подсчёта и пагинации', () => {
  for (const user of [admin, agent, employee]) {
    const { findMany, count } = query(user, {
      assignedToId: ' agent-2 ', assigneeRole: 'AGENT', status: 'IN_PROGRESS',
      page: '3', pageSize: '5',
    });
    const scope = user.role === 'ADMIN' ? {} : user.role === 'AGENT'
      ? { OR: [{ assignedToId: user.id }, { createdById: user.id }, { participants: { some: { userId: user.id } } }] }
      : { OR: [{ createdById: user.id }, { participants: { some: { userId: user.id } } }] };
    assert.deepEqual(findMany.where.AND, [
      scope,
      { status: 'IN_PROGRESS' },
      { assignedTo: { is: { role: 'AGENT' } } },
      { assignedToId: 'agent-2' },
    ]);
    assert.equal(count.where, findMany.where);
    assert.equal(findMany.skip, 10);
    assert.equal(findMany.take, 5);
    assert.equal('skip' in count, false);
    assert.equal('take' in count, false);
  }
  assert.deepEqual(query(admin, { assignedToId: 'agent-2' }).findMany.where.AND, [
    {}, { assignedToId: 'agent-2' },
  ]);
  assert.deepEqual(query(admin, { assignedToId: '' }), query(admin));
});

test('схема отклоняет неизвестные поля сортировки и слишком длинную категорию', () => {
  for (const values of [
    { sort: 'passwordHash_asc' }, { sort: 'category_ascending' },
    { sort: 'title_asc,id_desc' }, { categoryId: 'x'.repeat(65) },
    { statusGroup: 'all' }, { assigneeRole: 'OWNER' },
    { assignedToId: 'x'.repeat(65) }, { assignedToId: '   ' },
  ]) assert.throws(() => query(admin, values), (error) => error.status === 400);
});

test('группа открытых и фильтр «без исполнителя» сужают область доступа до подсчёта', () => {
  const result = query(agent, { statusGroup: 'open', assignedToId: 'none' });
  assert.deepEqual(result.findMany.where.AND, [
    { OR: [{ assignedToId: agent.id }, { createdById: agent.id }, { participants: { some: { userId: agent.id } } }] },
    { status: { in: ['NEW', 'IN_PROGRESS', 'WAITING'] } },
    { assignedToId: null },
  ]);
  assert.equal(result.count.where, result.findMany.where);
  assert.deepEqual(query(admin, { assignedToId: 'user-7' }).findMany.where.AND.at(-1), { assignedToId: 'user-7' });
  assert.throws(() => query(admin, { statusGroup: 'closed' }), (error) => error.status === 400);
});

test('поиск понимает номер заявки в виде с экрана: 42, #42, SD-0042, sd42', () => {
  const idFilter = (q) => query(admin, { q }).findMany.where.AND.at(-1).OR.find((part) => 'id' in part);
  for (const q of ['42', '#42', 'SD-0042', 'sd-42', 'sd42', 'SD0042'])
    assert.deepEqual(idFilter(q), { id: 42 }, q);
  for (const q of ['SD-', 'SD-0', 'abc42', '42abc', '99999999999'])
    assert.equal(idFilter(q), undefined, q);
});
