'use client';

import Link from 'next/link';
import { ArrowLeft, Compass, LayoutGrid, Ticket } from 'lucide-react';
import { useLanguage } from '../components/language-provider';
import { Brand } from '../components/servicedesk-shell';
import '../components/not-found.css';

export default function NotFound() {
  const { t } = useLanguage();

  return (
    <main className="not-found">
      <div className="not-found-brand">
        <Brand />
      </div>
      <div className="not-found-body">
        <span className="not-found-icon" aria-hidden="true">
          <Compass size={30} />
        </span>
        <span className="eyebrow">SERVICEDESK · 404</span>
        <h1>{t('Страница не найдена')}</h1>
        <p>{t('Возможно, ссылка устарела или у вас нет доступа к этому разделу.')}</p>
        <div className="not-found-actions">
          <button type="button" className="button secondary" onClick={() => window.history.back()}>
            <ArrowLeft size={16} /> {t('Назад')}
          </button>
          <Link className="button secondary" href="/tickets">
            <Ticket size={16} /> {t('К списку заявок')}
          </Link>
          <Link className="button primary" href="/">
            <LayoutGrid size={16} /> {t('В рабочее пространство')}
          </Link>
        </div>
      </div>
    </main>
  );
}
