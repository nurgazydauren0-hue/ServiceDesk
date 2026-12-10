# Путь заявки в коде: сотрудник → администратор → исполнитель → база данных

Ссылки ведут на файлы и строки проекта. В VS Code откройте предпросмотр (`Ctrl+Shift+V`) и кликайте по ссылкам с зажатым `Ctrl`.

## Общая цепочка любого запроса

```
Страница React → fetch('/api/...') → route.js → apiRoute() → проверка Zod
→ service-desk.js (права + транзакция) → Prisma → PostgreSQL (Neon)
```

```mermaid
sequenceDiagram
    actor S as Сотрудник
    actor A as Администратор
    actor I as Исполнитель (AGENT)
    participant API as Next.js API
    participant DB as PostgreSQL

    S->>API: POST /api/tickets
    API->>DB: INSERT Ticket (NEW) + TicketEvent CREATED
    A->>API: GET /api/tickets, /api/notifications
    API->>DB: SELECT … WHERE ticketScope(ADMIN) — все заявки
    A->>API: PATCH /api/tickets/:id { assignedToId }
    API->>DB: UPDATE Ticket.assignedToId + TicketEvent ASSIGNEE_CHANGED
    I->>API: PATCH /api/tickets/:id { status }
    API->>DB: UPDATE Ticket.status, resolvedAt + TicketEvent STATUS_CHANGED
    I->>API: POST /api/tickets/:id/comments
    API->>DB: INSERT Comment
    S->>API: POST /api/tickets/:id/rating
    API->>DB: INSERT TicketRating (CHECK 1–5) + TicketEvent RATED
```

- [`apiRoute()`](../lib/http.js#L4): защищает изменяющие запросы от подделки (запрос должен прийти с нашего сайта). Затем вызывает [`requireUser()`](../lib/auth.js#L24), который по сессии Auth.js определяет, кто вошёл. Если никто, ответ 401.
- [Zod-схемы](../lib/validation.js#L56): проверяют поля и отклоняют лишние.
- [`transaction()`](../lib/service-desk.js#L51): каждое изменение выполняется одной транзакцией `Serializable`. При конфликте одновременных правок транзакция повторяется до 3 раз.

## Шаг 1. Сотрудник создаёт заявку

| Слой | Где | Что делает |
|---|---|---|
| Интерфейс | [`NewTicketPage` → `submit`](../components/servicedesk-pages.jsx#L1518) | отправляет `POST /api/tickets` с названием, описанием, категорией и приоритетом |
| Маршрут | [`app/api/tickets/route.js`](../app/api/tickets/route.js) | проверяет данные по `ticketCreateSchema`, по умолчанию ставит приоритет `MEDIUM` |
| Сервис | [`createTicket()`](../lib/service-desk.js#L177) | `freshUser()` перечитывает пользователя из базы, `validCategory()` проверяет категорию, затем `db.ticket.create` |

**В базе данных** в одной транзакции появляются две строки:
- `Ticket`: `status = NEW`, `createdById` равен id сотрудника, `assignedToId = NULL`;
- `TicketEvent`: `type = CREATED`, первая запись в истории заявки.

Ответ `201 Created`, сотрудника переводит на страницу заявки.

## Шаг 2. Администратор видит новую заявку

Кто какие заявки видит, решает [`ticketScope()`](../lib/policies.js#L6):

| Роль | Условие WHERE |
|---|---|
| ADMIN | пустое: видит все заявки |
| AGENT | назначенные ему, созданные им и те, к которым он присоединился |
| USER | свои и те, где он нажал «У меня тоже» |

Это условие подставляется в каждый запрос к заявкам:
- в список ([`listTickets()`](../lib/service-desk.js#L153));
- в уведомления ([`getNotifications()`](../lib/notifications.js#L55), колокольчик);
- в панель «Требует внимания» на главной.

Поэтому новая заявка (`NEW`, без исполнителя) сразу появляется у администратора и не видна другим сотрудникам.

## Шаг 3. Администратор назначает исполнителя

| Слой | Где | Что делает |
|---|---|---|
| Интерфейс | [`AttentionPanel` → `assign`](../components/servicedesk-pages.jsx#L1014) или выбор исполнителя на странице заявки | отправляет `PATCH /api/tickets/:id` с `{ assignedToId }` |
| Маршрут | [`app/api/tickets/[id]/route.js`](../app/api/tickets/%5Bid%5D/route.js) | проверяет данные по `ticketUpdateSchema` |
| Сервис | [`updateTicket()`](../lib/service-desk.js#L193) | проверяет права, исполнителя и записывает историю |

Что проверяется в `updateTicket()`:
1. [`assertTicketAccess()`](../lib/policies.js#L49): может ли пользователь видеть заявку. Если нет, ответ 404, а не 403, чтобы не выдавать, что заявка существует.
2. Роль: менять исполнителя может только ADMIN, остальным ответ 403.
3. [`validAssignee()`](../lib/service-desk.js#L126): назначить можно только пользователя с ролью AGENT или ADMIN.
4. [`updateEvents()`](../lib/service-desk.js#L80): сравнивает старые и новые значения и готовит записи в историю.

**В базе данных**, тоже в одной транзакции:
- `UPDATE Ticket SET assignedToId = …`;
- новая строка `TicketEvent` с типом `ASSIGNEE_CHANGED`, прежним и новым именем исполнителя.

С этого момента `ticketScope()` исполнителя включает эту заявку (`assignedToId` равен его id). Она появляется у него в списке и в уведомлениях.

## Шаг 4. Исполнитель работает с заявкой

| Слой | Где | Что делает |
|---|---|---|
| Интерфейс | [`TicketDetailPage` → `update` / `addComment`](../components/servicedesk-pages.jsx#L1711) | `PATCH` со `{ status }` и `POST /api/tickets/:id/comments` |
| Права | [`canManageTicket()`](../lib/policies.js#L42) | исполнитель меняет **только статус** и только в назначенной ему заявке. Любое другое поле → 403 |
| Комментарий | [`addComment()`](../lib/service-desk.js#L249) | новая строка `Comment`, у заявки обновляется `updatedAt`. По этому полю участники получают уведомление |

Статусы идут так: `NEW → IN_PROGRESS → WAITING → RESOLVED → CLOSED`.
- При переходе в `RESOLVED` или `CLOSED` сервер сам записывает `resolvedAt`. Из этого поля в отчётах считается время решения.
- Каждая смена статуса записывается в `TicketEvent` как `STATUS_CHANGED` с прежним и новым значением.

## Шаг 5. Сотрудник оценивает решение

[`rateTicket()`](../lib/service-desk.js#L789) (`POST /api/tickets/:id/rating`): оценить может только автор и только решённую или закрытую заявку.

**В базе данных:**
- строка в `TicketRating` (связь 1:1 с заявкой);
- ограничение `CHECK (score BETWEEN 1 AND 5)` в самой базе не пропустит неверную оценку, даже если запрос придёт в обход сервера;
- событие `RATED` в истории.

## Таблицы на пути заявки

| Шаг | Таблица | Что происходит |
|---|---|---|
| Создание | `Ticket`, `TicketEvent` | новая строка и событие `CREATED` |
| Назначение | `Ticket.assignedToId → User` | связь с исполнителем, событие `ASSIGNEE_CHANGED` |
| Работа | `Ticket.status`, `Comment` | статус, `resolvedAt`, переписка |
| «У меня тоже» | `TicketParticipant`, `CommonProblem` | связь многие ко многим |
| Оценка | `TicketRating` | связь 1:1, `CHECK 1–5` |

Схема всех таблиц описана в [DATABASE.md](DATABASE.md), модели Prisma — в [schema.prisma](../prisma/schema.prisma).

## Главное для защиты

- Права проверяются **на сервере при каждом запросе**, а не только скрытием кнопок в интерфейсе.
- Изменение заявки и запись в историю сохраняются **одной транзакцией**: либо и то и другое, либо ничего.
- Роль пользователя каждый раз **перечитывается из базы** (`freshUser()`). Если администратор снял роль, она перестаёт действовать сразу.
