'use client';

// "Мой профиль": who I am and what I do — like a social profile it shows only
// the person and their own activity. Editing the name and the security notes
// live in Settings; colleagues' problems have their own tab ("Общие проблемы").
import Link from 'next/link';
import { Settings, Ticket } from 'lucide-react';
import { useLanguage } from './language-provider';
import { useCurrentUser } from './servicedesk-shell';
import ProfileActivity, { ProfileHero } from './profile-activity';

export default function ProfilePage() {
  const user = useCurrentUser();
  const { t } = useLanguage();
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('ВАШЕ ЛИЧНОЕ ПРОСТРАНСТВО')}</p>
          <h1>{t('Мой профиль')}</h1>
          <p>{t('Ваша статистика и заявки. Имя и безопасность — в настройках.')}</p>
        </div>
      </div>
      <ProfileHero
        person={user}
        actions={(
          <>
            <Link href="/settings" className="button secondary">
              <Settings size={16} /> {t('Настройки')}
            </Link>
            <Link href="/tickets" className="button secondary">
              <Ticket size={16} /> {t('Заявки')}
            </Link>
          </>
        )}
      />
      <ProfileActivity />
    </>
  );
}
