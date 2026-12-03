'use client';

// Profile: the person's own statistics and tickets, tickets they joined, and
// colleagues' open problems they can join with "У меня тоже".
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCheck,
  CircleCheck,
  Hand,
  Inbox,
  LogOut,
  Search,
  Star,
  Ticket,
  Timer,
  UsersRound,
  Wrench,
} from 'lucide-react';
import { useLanguage } from './language-provider';
import { useCurrentUser } from './servicedesk-shell';
import { Loading, Priority, ResourceError, Status, categoryLabel, request, useResource } from './servicedesk-pages';
import { showToast } from './toaster';
import { formatDate } from '../lib/date-format.js';
import './profile-activity.css';

const ticketCode = (id) => `SD-${String(id).padStart(4, '0')}`;

function hoursLabel(hours, t) {
  if (hours === null || hours === undefined) return '—';
  if (hours < 1) return t('{value} мин', { value: Math.max(1, Math.round(hours * 60)) });
  if (hours < 48) return t('{value} ч', { value: Math.round(hours) });
  return t('{value} дн.', { value: Math.round(hours / 24) });
}

function Stat({ icon: Icon, value, label, tone = 'blue' }) {
  return (
    <div className={`pa-stat tone-${tone}`}>
      <span className="pa-stat-icon"><Icon size={18} /></span>
      <span>
        <strong>{value}</strong>
        <span>{label}</span>
      </span>
    </div>
  );
}

function TicketRow({ ticket, action }) {
  const { t, locale } = useLanguage();
  return (
    <li className="pa-row">
      <Link href={`/tickets/${ticket.id}`} className="pa-row-title">
        <span className="ticket-id">{ticketCode(ticket.id)}</span>
        <span>{ticket.title}</span>
      </Link>
      <span className="pa-row-meta">
        {categoryLabel(ticket.category?.name, t)} · {formatDate(ticket.createdAt, locale)}
      </span>
      <span className="pa-row-badges">
        <Priority value={ticket.priority} />
        <Status value={ticket.status} />
        {action}
      </span>
    </li>
  );
}

export default function ProfileActivity() {
  const { t, locale } = useLanguage();
  const user = useCurrentUser();
  const overview = useResource('/api/profile/overview');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const shared = useResource(`/api/tickets/shared?${new URLSearchParams({ q: query })}`);
  const [busy, setBusy] = useState(null);
  const [failure, setFailure] = useState('');

  async function join(ticket) {
    setBusy(ticket.id);
    setFailure('');
    try {
      await request(`/api/tickets/${ticket.id}/participants`, { method: 'POST' });
      showToast(t('Вы присоединились к заявке {id}. Теперь вы видите переписку и получаете уведомления.', { id: ticketCode(ticket.id) }));
      overview.reload();
      shared.reload();
    } catch (error) {
      setFailure(error.message);
    } finally {
      setBusy(null);
    }
  }

  async function leave(ticket) {
    setBusy(ticket.id);
    setFailure('');
    try {
      await request(`/api/tickets/${ticket.id}/participants`, { method: 'DELETE' });
      showToast(t('Вы вышли из заявки {id}.', { id: ticketCode(ticket.id) }));
      overview.reload();
      shared.reload();
    } catch (error) {
      setFailure(error.message);
    } finally {
      setBusy(null);
    }
  }

  const data = overview.data;
  const s = data?.stats;
  return (
    <div className="profile-activity">
      <section className="panel pa-panel" aria-labelledby="pa-stats-title">
        <div className="panel-heading">
          <div>
            <h2 id="pa-stats-title">{t('Моя статистика')}</h2>
            <p>{t('Ваши личные данные по заявкам')}</p>
          </div>
        </div>
        {overview.loading && !data ? (
          <Loading variant="cards" />
        ) : overview.error ? (
          <ResourceError error={overview.error} retry={overview.reload} />
        ) : (
          <div className="pa-stats">
            <Stat icon={Ticket} value={s.created.toLocaleString(locale)} label={t('Создано заявок')} />
            <Stat icon={Inbox} tone="amber" value={s.open.toLocaleString(locale)} label={t('Открыто сейчас')} />
            <Stat icon={CheckCheck} tone="green" value={s.resolved.toLocaleString(locale)} label={t('Решено')} />
            <Stat icon={Timer} tone="purple" value={hoursLabel(s.resolutionHours, t)} label={t('Среднее время решения')} />
            <Stat icon={UsersRound} tone="blue" value={s.joined.toLocaleString(locale)} label={t('Присоединился к заявкам')} />
            {s.assignedOpen !== undefined && (
              <>
                <Stat icon={Wrench} tone="amber" value={s.assignedOpen.toLocaleString(locale)} label={t('Назначено мне, открыто')} />
                <Stat icon={CircleCheck} tone="green" value={s.assignedResolved.toLocaleString(locale)} label={t('Решено мной как исполнителем')} />
                <Stat
                  icon={Star}
                  tone="amber"
                  value={s.ratingCount
                    ? `${s.ratingAverage.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} / 5`
                    : '—'}
                  label={s.ratingCount
                    ? t('Средняя оценка моих решений ({count})', { count: s.ratingCount.toLocaleString(locale) })
                    : t('Моих решений ещё не оценили')}
                />
              </>
            )}
          </div>
        )}
      </section>

      {failure && <p className="pa-error" role="alert">{t(failure)}</p>}

      <div className="pa-columns">
        <section className="panel pa-panel" aria-labelledby="pa-mine-title">
          <div className="panel-heading">
            <div>
              <h2 id="pa-mine-title">{t('Мои заявки')}</h2>
              <p>{t('Заявки, которые вы создали')}</p>
            </div>
            <Link href="/tickets?mine=1" className="text-link">
              {t('Все мои заявки')} <ArrowRight size={15} />
            </Link>
          </div>
          {data?.myTickets?.length ? (
            <ul className="pa-list">{data.myTickets.map((ticket) => <TicketRow key={ticket.id} ticket={ticket} />)}</ul>
          ) : !overview.loading && (
            <p className="pa-empty">{t('Вы ещё не создавали заявок.')}</p>
          )}
        </section>
        <section className="panel pa-panel" aria-labelledby="pa-joined-title">
          <div className="panel-heading">
            <div>
              <h2 id="pa-joined-title">{t('Я присоединился')}</h2>
              <p>{t('Заявки коллег с такой же проблемой, как у вас')}</p>
            </div>
          </div>
          {data?.joinedTickets?.length ? (
            <ul className="pa-list">
              {data.joinedTickets.map((ticket) => (
                <TicketRow
                  key={ticket.id}
                  ticket={ticket}
                  action={(
                    <button type="button" className="button secondary small" disabled={busy === ticket.id} onClick={() => leave(ticket)}>
                      <LogOut size={14} /> {t('Выйти')}
                    </button>
                  )}
                />
              ))}
            </ul>
          ) : !overview.loading && (
            <p className="pa-empty">{t('Пока ни к одной заявке. Найдите общую проблему ниже.')}</p>
          )}
        </section>
      </div>

      <section className="panel pa-panel" aria-labelledby="pa-shared-title">
        <div className="panel-heading">
          <div>
            <h2 id="pa-shared-title"><Hand size={18} /> {t('Общие проблемы коллег')}</h2>
            <p>{t('Открытые заявки других сотрудников. Если у вас то же самое — нажмите «У меня тоже», и вы будете видеть переписку и получать уведомления.')}</p>
          </div>
          <label className="search-field pa-search">
            <Search size={17} />
            <input
              aria-label={t('Поиск общей проблемы')}
              placeholder={t('Например, Wi-Fi или принтер')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
        {shared.loading && !shared.data ? (
          <Loading variant="rows" />
        ) : shared.error ? (
          <ResourceError error={shared.error} retry={shared.reload} />
        ) : shared.data.tickets.length ? (
          <ul className="pa-list">
            {shared.data.tickets.map((ticket) => (
              <li key={ticket.id} className="pa-row">
                <span className="pa-row-title">
                  <span className="ticket-id">{ticketCode(ticket.id)}</span>
                  <span>{ticket.title}</span>
                </span>
                <span className="pa-row-meta">
                  {categoryLabel(ticket.category?.name, t)} · {formatDate(ticket.createdAt, locale)}
                  {ticket.participants > 0 && ` · ${t('уже присоединились: {count}', { count: ticket.participants })}`}
                </span>
                <span className="pa-row-badges">
                  <Status value={ticket.status} />
                  <button type="button" className="button primary small" disabled={busy === ticket.id} onClick={() => join(ticket)}>
                    <Hand size={14} /> {t('У меня тоже')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pa-empty">{t(query ? 'Ничего не найдено' : 'Открытых заявок коллег сейчас нет.')}</p>
        )}
        {user.role === 'ADMIN' && (
          <p className="pa-note">{t('Администратор и так видит все заявки; присоединение нужно, чтобы получать уведомления как участник.')}</p>
        )}
      </section>
    </div>
  );
}
