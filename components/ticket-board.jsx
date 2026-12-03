'use client';

// Kanban board: tickets in columns by status. Moving a card sends the same
// PATCH /api/tickets/:id { status } as the status select, so the server checks
// the same rules: an administrator moves any ticket, an agent only assigned ones.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { GripVertical } from 'lucide-react';
import { useLanguage } from './language-provider';
import { useCurrentUser } from './servicedesk-shell';
import { Message, Priority, UserName, categoryLabel, request, statusLabels } from './servicedesk-pages';
import { showToast } from './toaster';
import './ticket-board.css';

const COLUMNS = ['NEW', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSED'];
const ticketCode = (id) => `SD-${String(id).padStart(4, '0')}`;

function canMove(user, ticket) {
  return user.role === 'ADMIN' || (user.role === 'AGENT' && ticket.assignedToId === user.id);
}

export default function TicketBoard({ tickets, total, limit }) {
  const { t, locale } = useLanguage();
  const user = useCurrentUser();
  const [items, setItems] = useState(tickets);
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState('');
  const [busy, setBusy] = useState(null);
  const [failure, setFailure] = useState('');
  useEffect(() => setItems(tickets), [tickets]);

  async function move(ticket, status) {
    if (!ticket || ticket.status === status || !canMove(user, ticket)) return;
    const previous = ticket.status;
    setFailure('');
    setBusy(ticket.id);
    // Optimistic: the card moves at once and comes back if the server refuses.
    setItems((list) => list.map((item) => (item.id === ticket.id ? { ...item, status } : item)));
    try {
      await request(`/api/tickets/${ticket.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      showToast(t('Заявка {id}: статус «{status}».', { id: ticketCode(ticket.id), status: t(statusLabels[status]) }));
    } catch (error) {
      setItems((list) => list.map((item) => (item.id === ticket.id ? { ...item, status: previous } : item)));
      setFailure(error.message);
    } finally {
      setBusy(null);
    }
  }

  const movable = user.role !== 'EMPLOYEE';
  return (
    <div className="board">
      <p className="board-hint">
        {t(movable
          ? 'Перетащите карточку в другую колонку или выберите статус в карточке.'
          : 'Статус заявки меняют исполнитель и администратор.')}
        {total > limit && ` ${t('Показаны первые {count} заявок — уточните поиск.', { count: limit })}`}
      </p>
      <Message>{failure}</Message>
      <div className="board-scroll">
        <div className="board-columns">
          {COLUMNS.map((status) => {
            const column = items.filter((ticket) => ticket.status === status);
            const droppable = dragging && dragging.status !== status;
            return (
              <section
                key={status}
                className={`board-column status-col-${status.toLowerCase()}${over === status && droppable ? ' is-over' : ''}`}
                aria-label={t(statusLabels[status])}
                onDragOver={(event) => {
                  if (!droppable) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  if (over !== status) setOver(status);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setOver('');
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setOver('');
                  move(dragging, status);
                  setDragging(null);
                }}
              >
                <header>
                  <i aria-hidden="true" />
                  <h2>{t(statusLabels[status])}</h2>
                  <span className="count-pill">{column.length.toLocaleString(locale)}</span>
                </header>
                <ul>
                  {column.map((ticket) => {
                    const allowed = canMove(user, ticket);
                    return (
                      <li
                        key={ticket.id}
                        className={`board-card priority-row-${ticket.priority?.toLowerCase()}${allowed ? ' is-movable' : ''}${dragging?.id === ticket.id ? ' is-dragging' : ''}${busy === ticket.id ? ' is-busy' : ''}`}
                        draggable={allowed}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', String(ticket.id));
                          setDragging(ticket);
                        }}
                        onDragEnd={() => { setDragging(null); setOver(''); }}
                      >
                        <div className="board-card-top">
                          {allowed && <GripVertical size={14} className="board-grip" aria-hidden="true" />}
                          <span className="ticket-id">{ticketCode(ticket.id)}</span>
                          <Priority value={ticket.priority} />
                        </div>
                        <Link href={`/tickets/${ticket.id}`} className="board-card-title" draggable={false}>
                          {ticket.title}
                        </Link>
                        <span className="board-card-category">{categoryLabel(ticket.category?.name, t)}</span>
                        <div className="board-card-bottom">
                          <UserName user={ticket.assignedTo} />
                          {allowed && (
                            <select
                              aria-label={t('Статус заявки {id}', { id: ticketCode(ticket.id) })}
                              value={ticket.status}
                              disabled={busy === ticket.id}
                              onChange={(event) => move(ticket, event.target.value)}
                            >
                              {COLUMNS.map((value) => (
                                <option key={value} value={value}>{t(statusLabels[value])}</option>
                              ))}
                            </select>
                          )}
                        </div>
                      </li>
                    );
                  })}
                  {!column.length && <li className="board-empty">{t('Пусто')}</li>}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
