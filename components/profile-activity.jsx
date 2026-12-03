'use client';

// Profile: the person's header card, statistics, own tickets and the tickets
// they joined. The same pieces build a colleague's profile (/people/[id]).
import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarDays,
  CheckCheck,
  CircleCheck,
  Inbox,
  LogOut,
  Mail,
  ShieldCheck,
  Star,
  Ticket,
  Timer,
  UsersRound,
  Wrench,
} from 'lucide-react';
import { useLanguage } from './language-provider';
import { avatarProps, initials, roleLabels } from './servicedesk-shell';
import { Loading, Priority, ResourceError, Status, categoryLabel, request, useResource } from './servicedesk-pages';
import { showToast } from './toaster';
import { formatDate } from '../lib/date-format.js';
import './profile-activity.css';

export const ticketCode = (id) => `SD-${String(id).padStart(4, '0')}`;

function hoursLabel(hours, t) {
  if (hours === null || hours === undefined) return '—';
  if (hours < 1) return t('{value} мин', { value: Math.max(1, Math.round(hours * 60)) });
  if (hours < 48) return t('{value} ч', { value: Math.round(hours) });
  return t('{value} дн.', { value: Math.round(hours / 24) });
}

export function Stat({ icon: Icon, value, label, tone = 'blue' }) {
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

export function TicketRow({ ticket, action, showAuthor = false }) {
  const { t, locale } = useLanguage();
  return (
    <li className="pa-row">
      <Link href={`/tickets/${ticket.id}`} className="pa-row-title">
        <span className="ticket-id">{ticketCode(ticket.id)}</span>
        <span>{ticket.title}</span>
      </Link>
      <span className="pa-row-meta">
        {categoryLabel(ticket.category?.name, t)} · {formatDate(ticket.createdAt, locale)}
        {showAuthor && ticket.createdBy && (
          <>
            {' · '}{t('автор')}{' '}
            <Link href={`/people/${ticket.createdBy.id}`} className="pa-person-link">{ticket.createdBy.name}</Link>
          </>
        )}
      </span>
      <span className="pa-row-badges">
        <Priority value={ticket.priority} />
        <Status value={ticket.status} />
        {action}
      </span>
    </li>
  );
}

/** Header card: avatar, name, role, email (when visible) and joining date. */
export function ProfileHero({ person, actions }) {
  const { t, locale } = useLanguage();
  return (
    <section className="panel profile-hero">
      <span className="profile-avatar" {...avatarProps(person)}>{initials(person.name)}</span>
      <div className="profile-hero-text">
        <h2>{person.name}</h2>
        <span className="role-badge"><ShieldCheck size={14} /> {t(roleLabels[person.role])}</span>
        <p>
          {person.email && <span><Mail size={14} /> {person.email}</span>}
          <span><CalendarDays size={14} /> {t('В команде с {date}', { date: formatDate(person.createdAt, locale, true) })}</span>
        </p>
      </div>
      {actions && <div className="profile-hero-actions">{actions}</div>}
    </section>
  );
}

/** Ticket statistics of a person; specialists and admins also get assignee numbers. */
export function ProfileStats({ stats: s, own = true }) {
  const { t, locale } = useLanguage();
  const n = (value) => value.toLocaleString(locale);
  return (
    <div className="pa-stats">
      <Stat icon={Ticket} value={n(s.created)} label={t('Создано заявок')} />
      <Stat icon={Inbox} tone="amber" value={n(s.open)} label={t('Открыто сейчас')} />
      <Stat icon={CheckCheck} tone="green" value={n(s.resolved)} label={t('Решено')} />
      <Stat icon={Timer} tone="purple" value={hoursLabel(s.resolutionHours, t)} label={t('Среднее время решения')} />
      <Stat icon={UsersRound} tone="blue" value={n(s.joined)} label={t('Присоединился к заявкам')} />
      {s.assignedOpen !== undefined && (
        <>
          <Stat icon={Wrench} tone="amber" value={n(s.assignedOpen)} label={t(own ? 'Назначено мне, открыто' : 'Назначено, открыто')} />
          <Stat icon={CircleCheck} tone="green" value={n(s.assignedResolved)} label={t(own ? 'Решено мной как исполнителем' : 'Решено как исполнитель')} />
          <Stat
            icon={Star}
            tone="amber"
            value={s.ratingCount
              ? `${s.ratingAverage.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} / 5`
              : '—'}
            label={s.ratingCount
              ? t(own ? 'Средняя оценка моих решений ({count})' : 'Средняя оценка решений ({count})', { count: n(s.ratingCount) })
              : t(own ? 'Моих решений ещё не оценили' : 'Решения ещё не оценивали')}
          />
        </>
      )}
    </div>
  );
}

export default function ProfileActivity() {
  const { t } = useLanguage();
  const overview = useResource('/api/profile/overview');
  const [busy, setBusy] = useState(null);
  const [failure, setFailure] = useState('');

  async function leave(ticket) {
    setBusy(ticket.id);
    setFailure('');
    try {
      await request(`/api/tickets/${ticket.id}/participants`, { method: 'DELETE' });
      showToast(t('Вы вышли из заявки {id}.', { id: ticketCode(ticket.id) }));
      overview.reload();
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
          <ProfileStats stats={s} />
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
            <Link href="/shared" className="text-link">
              {t('Общие проблемы')} <ArrowRight size={15} />
            </Link>
          </div>
          {data?.joinedTickets?.length ? (
            <ul className="pa-list">
              {data.joinedTickets.map((ticket) => (
                <TicketRow
                  key={ticket.id}
                  ticket={ticket}
                  showAuthor
                  action={(
                    <button type="button" className="button secondary small" disabled={busy === ticket.id} onClick={() => leave(ticket)}>
                      <LogOut size={14} /> {t('Выйти')}
                    </button>
                  )}
                />
              ))}
            </ul>
          ) : !overview.loading && (
            <p className="pa-empty">
              {t('Пока ни к одной заявке.')}{' '}
              <Link href="/shared" className="text-link">{t('Найти общую проблему')}</Link>
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
