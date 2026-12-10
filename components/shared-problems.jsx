'use client';

// "Общие проблемы": open tickets of colleagues. If you have the same problem,
// press "У меня тоже" — you stay in the list marked as joined, see the
// conversation and get notifications. Everybody sees who already joined, and
// the author's name opens their profile.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check, Hand, LoaderCircle, LogOut, Search, UsersRound } from 'lucide-react';
import { useLanguage } from './language-provider';
import { avatarProps, initials, useCurrentUser } from './servicedesk-shell';
import { Loading, Priority, ResourceError, Status, categoryLabel, request, useResource } from './servicedesk-pages';
import { ticketCode } from './profile-activity';
import { showToast } from './toaster';
import { formatDate } from '../lib/date-format.js';
import './shared-problems.css';

const filters = [
  { value: 'all', label: 'Все' },
  { value: 'joined', label: 'Я присоединился' },
];

export function PersonLink({ person, className = '' }) {
  return (
    <Link href={`/people/${person.id}`} className={`person-link ${className}`.trim()}>
      <span className="mini-avatar" {...avatarProps(person)}>{initials(person.name)}</span>
      <span>{person.name}</span>
    </Link>
  );
}

/** "Присоединились: Аня, Ержан и ещё 3" with a stack of avatars linking to profiles. */
function Participants({ ticket }) {
  const { t } = useLanguage();
  const user = useCurrentUser();
  if (!ticket.participantCount) {
    return <span className="shared-nobody">{t('Пока никто не присоединился — будьте первым.')}</span>;
  }
  const rest = ticket.participantCount - ticket.participants.length;
  return (
    <span className="shared-people">
      <UsersRound size={14} aria-hidden="true" />
      <span>{t('Присоединились:')}</span>
      {ticket.participants.map((person, index) => (
        <span key={person.id} className="shared-person">
          {person.id === user.id ? (
            <strong>{t('вы')}</strong>
          ) : (
            <Link href={`/people/${person.id}`} title={person.name}>{person.name}</Link>
          )}
          {index < ticket.participants.length - 1 || rest > 0 ? ',' : ''}
        </span>
      ))}
      {rest > 0 && <span>{t('и ещё {count}', { count: rest })}</span>}
    </span>
  );
}

export function SharedProblemRow({ ticket, busy, onJoin, onLeave, showAuthor = true }) {
  const { t, locale } = useLanguage();
  const user = useCurrentUser();
  // A joined ticket opens like your own; the administrator can open any ticket.
  const canOpen = ticket.joined || user.role === 'ADMIN';
  const Title = canOpen ? Link : 'span';
  return (
    <li className={`shared-row ${ticket.joined ? 'is-joined' : ''}`}>
      <div className="shared-main">
        <Title {...(canOpen ? { href: `/tickets/${ticket.id}` } : {})} className="shared-title">
          <span className="ticket-id">{ticketCode(ticket.id)}</span>
          <span>{ticket.title}</span>
          {canOpen && <ArrowUpRight size={15} aria-hidden="true" />}
        </Title>
        <span className="shared-meta">
          {categoryLabel(ticket.category?.name, t)} · {formatDate(ticket.createdAt, locale)}
          {showAuthor && (
            <>
              {' · '}
              <span className="shared-author">{t('автор')} <PersonLink person={ticket.author} /></span>
            </>
          )}
        </span>
        {ticket.commonProblem && (
          <span className="shared-common-problem">
            {t('Карточка общей проблемы: {id}', { id: `CP-${String(ticket.commonProblem.id).padStart(4, '0')}` })}
          </span>
        )}
        <Participants ticket={ticket} />
      </div>
      <div className="shared-actions">
        <Priority value={ticket.priority} />
        <Status value={ticket.status} />
        {ticket.joined ? (
          <>
            <span className="shared-joined-badge"><Check size={14} /> {t('Вы присоединились')}</span>
            <button type="button" className="button secondary small" disabled={busy} onClick={() => onLeave(ticket)}>
              {busy ? <LoaderCircle size={14} className="spin" /> : <LogOut size={14} />} {t('Выйти')}
            </button>
          </>
        ) : (
          <button type="button" className="button primary small" disabled={busy} onClick={() => onJoin(ticket)}>
            {busy ? <LoaderCircle size={14} className="spin" /> : <Hand size={14} />} {t('У меня тоже')}
          </button>
        )}
      </div>
    </li>
  );
}

/** Join / leave with a toast; `reload` refreshes whatever list shows the rows. */
export function useJoinActions(reload) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(null);
  const [failure, setFailure] = useState('');
  async function run(ticket, method, message) {
    setBusy(ticket.id);
    setFailure('');
    try {
      await request(`/api/tickets/${ticket.id}/participants`, { method });
      showToast(t(message, { id: ticketCode(ticket.id) }));
      reload();
    } catch (error) {
      setFailure(error.message);
    } finally {
      setBusy(null);
    }
  }
  return {
    busy,
    failure,
    join: (ticket) => run(ticket, 'POST', 'Вы присоединились к заявке {id}. Теперь вы видите переписку и получаете уведомления.'),
    leave: (ticket) => run(ticket, 'DELETE', 'Вы вышли из заявки {id}.'),
  };
}

export default function SharedProblemsPage() {
  const { t, locale } = useLanguage();
  const user = useCurrentUser();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const shared = useResource(`/api/tickets/shared?${new URLSearchParams({ q: query, filter })}`);
  const actions = useJoinActions(shared.reload);
  const tickets = shared.data?.tickets || [];

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('ВМЕСТЕ РЕШАЕТСЯ БЫСТРЕЕ')}</p>
          <h1>{t('Общие проблемы')}</h1>
          <p>{t('Открытые заявки коллег. Если у вас то же самое — нажмите «У меня тоже»: вы увидите переписку и будете получать уведомления, а исполнитель поймёт, что проблема массовая.')}</p>
        </div>
      </div>

      <section className="panel shared-panel" aria-label={t('Общие проблемы')}>
        <div className="shared-toolbar">
          <div className="shared-tabs" role="group" aria-label={t('Фильтр общих проблем')}>
            {filters.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {t(label)}
              </button>
            ))}
          </div>
          <label className="search-field shared-search">
            <Search size={17} />
            <input
              aria-label={t('Поиск общей проблемы')}
              placeholder={t('Например, Wi-Fi или принтер')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
        {actions.failure && <p className="pa-error shared-error" role="alert">{t(actions.failure)}</p>}
        {shared.loading && !shared.data ? (
          <Loading variant="rows" />
        ) : shared.error ? (
          <ResourceError error={shared.error} retry={shared.reload} />
        ) : tickets.length ? (
          <>
            <p className="shared-count" aria-live="polite">{t('Показано: {count}', { count: tickets.length.toLocaleString(locale) })}</p>
            <ul className="shared-list">
              {tickets.map((ticket) => (
                <SharedProblemRow
                  key={ticket.id}
                  ticket={ticket}
                  busy={actions.busy === ticket.id}
                  onJoin={actions.join}
                  onLeave={actions.leave}
                />
              ))}
            </ul>
          </>
        ) : (
          <p className="pa-empty shared-empty">
            {t(query
              ? 'Ничего не найдено'
              : filter === 'joined'
                ? 'Вы пока не присоединились ни к одной открытой заявке.'
                : 'Открытых заявок коллег сейчас нет.')}
          </p>
        )}
        {user.role === 'ADMIN' && (
          <p className="pa-note">{t('Администратор и так видит все заявки; присоединение нужно, чтобы получать уведомления как участник.')}</p>
        )}
      </section>
    </>
  );
}
