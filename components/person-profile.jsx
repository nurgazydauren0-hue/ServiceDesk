'use client';

// A colleague's profile (/people/[id]): who they are, their statistics, their
// tickets that you are allowed to open, and their open problems you can join.
// The email is shown to an administrator only.
import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Hand, Mail } from 'lucide-react';
import { useLanguage } from './language-provider';
import { useCurrentUser } from './servicedesk-shell';
import { Loading, ResourceError, useResource } from './servicedesk-pages';
import { ProfileHero, ProfileStats, TicketRow } from './profile-activity';
import { SharedProblemRow, useJoinActions } from './shared-problems';
import './shared-problems.css';

export default function PersonProfilePage({ id }) {
  const { t } = useLanguage();
  const user = useCurrentUser();
  const router = useRouter();
  const profile = useResource(`/api/people/${encodeURIComponent(id)}`);
  const actions = useJoinActions(profile.reload);
  const data = profile.data;
  const self = data?.self || id === user.id;

  // Your own page is "Мой профиль".
  useEffect(() => {
    if (self) router.replace('/profile');
  }, [self, router]);

  const heading = (
    <div className="page-heading">
      <div>
        <Link href="/shared" className="back-link" onClick={(event) => {
          if (window.history.length > 1) {
            event.preventDefault();
            router.back();
          }
        }}>
          <ArrowLeft size={16} /> {t('Назад')}
        </Link>
        <p className="eyebrow">{t('ПРОФИЛЬ СОТРУДНИКА')}</p>
        <h1>{data?.person?.name || t('Профиль сотрудника')}</h1>
      </div>
    </div>
  );

  if (self || (profile.loading && !data)) return <>{heading}<Loading variant="cards" /></>;
  if (profile.error) return <>{heading}<ResourceError error={profile.error} retry={profile.reload} /></>;

  const { person, stats, tickets, shared } = data;
  const firstName = person.name.split(/\s+/)[0];
  return (
    <>
      {heading}
      <ProfileHero
        person={person}
        actions={person.email ? (
          <a href={`mailto:${person.email}`} className="button secondary">
            <Mail size={16} /> {t('Написать')}
          </a>
        ) : null}
      />
      <div className="profile-activity">
        <section className="panel pa-panel" aria-labelledby="person-stats-title">
          <div className="panel-heading">
            <div>
              <h2 id="person-stats-title">{t('Статистика')}</h2>
              <p>{t('Заявки сотрудника в цифрах')}</p>
            </div>
          </div>
          <ProfileStats stats={stats} own={false} />
        </section>

        {actions.failure && <p className="pa-error" role="alert">{t(actions.failure)}</p>}

        <section className="panel pa-panel" aria-labelledby="person-shared-title">
          <div className="panel-heading">
            <div>
              <h2 id="person-shared-title"><Hand size={18} /> {t('Открытые проблемы — можно присоединиться')}</h2>
              <p>{t('Если у вас то же самое, нажмите «У меня тоже».')}</p>
            </div>
          </div>
          {shared.length ? (
            <ul className="shared-list">
              {shared.map((ticket) => (
                <SharedProblemRow
                  key={ticket.id}
                  ticket={ticket}
                  busy={actions.busy === ticket.id}
                  onJoin={actions.join}
                  onLeave={actions.leave}
                  showAuthor={false}
                />
              ))}
            </ul>
          ) : (
            <p className="pa-empty">{t('Сейчас нет заявок, к которым можно присоединиться.')}</p>
          )}
        </section>

        <section className="panel pa-panel" aria-labelledby="person-tickets-title">
          <div className="panel-heading">
            <div>
              <h2 id="person-tickets-title">{t('Заявки сотрудника')}</h2>
              <p>{t('Только те, которые вам доступны')}</p>
            </div>
          </div>
          {tickets.length ? (
            <ul className="pa-list">{tickets.map((ticket) => <TicketRow key={ticket.id} ticket={ticket} />)}</ul>
          ) : (
            <p className="pa-empty">{t('{name} пока не создавал(а) заявок, доступных вам.', { name: firstName })}</p>
          )}
        </section>
      </div>
    </>
  );
}
