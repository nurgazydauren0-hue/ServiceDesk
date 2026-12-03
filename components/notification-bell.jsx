'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Bell, CheckCheck, FilePlus2, MessageSquare, RefreshCw, RotateCcw } from 'lucide-react';
import AnimatedNavIcon from './animated-nav-icon';
import { useLanguage } from './language-provider';
import { formatDate } from '../lib/date-format.js';
import { useNotificationReadState } from './use-notification-read-state';
import './notification-bell.css';

// Matches NOTIFICATION_LIMIT on the server: a full feed may hide older unread events.
const FEED_LIMIT = 40;

const labels = {
  ticket_created: 'Новая заявка',
  ticket_updated: 'Заявка обновлена',
  comment_added: 'Новый комментарий',
};

export default function NotificationBell({ user, onNavigate }) {
  const { t, locale } = useLanguage();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const notificationMode = searchParams.get('notifications');
  const [open, setOpen] = useState(false);
  const [onlyNew, setOnlyNew] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const { readIds, markRead, markUnread } = useNotificationReadState(user.id);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const unread = notifications.filter((item) => !readIds.includes(item.id)).length;
  const unreadLabel = unread > 99 ? '99+' : notifications.length >= FEED_LIMIT ? `${unread}+` : String(unread);
  // Ring once whenever the number of unread notifications grows.
  const [ringing, setRinging] = useState(false);
  const previousUnread = useRef(0);
  useEffect(() => {
    const grew = unread > previousUnread.current;
    previousUnread.current = unread;
    if (!grew) return undefined;
    setRinging(true);
    const timer = setTimeout(() => setRinging(false), 1900);
    return () => clearTimeout(timer);
  }, [unread]);
  const visibleNotifications = onlyNew
    ? notifications.filter((item) => item.type === 'ticket_created' && item.status === 'NEW')
    : notifications;
  const visibleUnread = visibleNotifications.filter((item) => !readIds.includes(item.id)).length;

  useEffect(() => {
    const showNew = notificationMode === 'new';
    setOnlyNew(showNew);
    setOpen(showNew);
    if (showNew) {
      window.dispatchEvent(new CustomEvent('servicedesk:header-menu', { detail: 'notifications' }));
      setRefreshVersion((value) => value + 1);
    }
  }, [pathname, notificationMode]);

  useEffect(() => {
    setNotifications([]);
  }, [user.id, user.role]);

  useEffect(() => {
    let active = true;
    let pending = false;
    let controller;

    async function load() {
      if (pending) return;
      pending = true;
      controller = new AbortController();
      try {
        const response = await fetch('/api/notifications', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('NotificationsUnavailable');
        const result = await response.json();
        if (!Array.isArray(result.notifications)) throw new Error('InvalidNotifications');
        if (active) {
          setNotifications(result.notifications);
          setFailed(false);
        }
      } catch (error) {
        if (active && error.name !== 'AbortError') setFailed(true);
      } finally {
        pending = false;
        if (active) setLoading(false);
      }
    }

    function refreshWhenVisible() {
      if (!document.hidden) load();
    }
    setLoading(true);
    load();
    const timer = window.setInterval(refreshWhenVisible, 30_000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    window.addEventListener('focus', refreshWhenVisible);
    window.addEventListener('servicedesk:ticket-created', load);
    window.addEventListener('servicedesk:ticket-updated', load);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window.removeEventListener('focus', refreshWhenVisible);
      window.removeEventListener('servicedesk:ticket-created', load);
      window.removeEventListener('servicedesk:ticket-updated', load);
    };
  }, [user.id, user.role, refreshVersion]);

  useEffect(() => {
    function outside(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    function escape(event) {
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    function otherMenu(event) {
      if (event.detail !== 'notifications') setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('servicedesk:header-menu', otherMenu);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('servicedesk:header-menu', otherMenu);
    };
  }, [open]);

  function toggle() {
    if (!open) {
      setOnlyNew(false);
      window.dispatchEvent(new CustomEvent('servicedesk:header-menu', { detail: 'notifications' }));
      setRefreshVersion((value) => value + 1);
    }
    setOpen((value) => !value);
  }

  return (
    <div className="notification-menu" ref={rootRef}>
      <button
        type="button"
        className="notification-trigger"
        data-header-menu-trigger
        ref={triggerRef}
        aria-label={unread ? t('Уведомления: непрочитанных {count}', { count: unread }) : t('Уведомления')}
        title={t('Уведомления')}
        aria-expanded={open}
        aria-controls={open ? 'notification-panel' : undefined}
        onClick={toggle}
      >
        <AnimatedNavIcon kind="bell" size={20} ringing={ringing} />
        {unread > 0 && <span className="notification-count" aria-hidden="true">{unreadLabel}</span>}
      </button>
      {open && (
        <section className="notification-panel" id="notification-panel" aria-label={t(onlyNew ? 'Новые заявки' : 'Уведомления')}>
          <div className="notification-heading">
            <h2>{t(onlyNew ? 'Новые заявки' : 'Уведомления')}</h2>
            <div className="notification-heading-actions">
              <button
                type="button"
                className="notification-mark-all"
                disabled={!visibleUnread}
                title={t('Отметить все прочитанными')}
                aria-label={t('Отметить все прочитанными')}
                onClick={() => markRead(visibleNotifications.map((item) => item.id))}
              >
                <CheckCheck size={19} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="notification-mark-all"
                disabled={visibleUnread === visibleNotifications.length}
                title={t('Отметить все непрочитанными')}
                aria-label={t('Отметить все непрочитанными')}
                onClick={() => markUnread(visibleNotifications.map((item) => item.id))}
              >
                <RotateCcw size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
          {failed && (
            <div className="notification-error" role="status">
              <span>{t('Не удалось обновить уведомления.')}</span>
              <button type="button" onClick={() => setRefreshVersion((value) => value + 1)}>{t('Повторить')}</button>
            </div>
          )}
          {loading && !visibleNotifications.length ? (
            <p className="notification-empty" role="status">{t('Загрузка уведомлений…')}</p>
          ) : !visibleNotifications.length && !failed ? (
            <div className="notification-empty">
              <Bell size={25} aria-hidden="true" />
              <strong>{t(onlyNew ? 'Новых заявок пока нет' : 'Новых уведомлений пока нет')}</strong>
              <p>{t(onlyNew ? 'Здесь появятся новые заявки, доступные вам.' : 'Здесь появятся новые заявки, изменения и комментарии.')}</p>
            </div>
          ) : visibleNotifications.length > 0 ? (
            <ul className="notification-list">
              {visibleNotifications.map((item) => {
                const isUnread = !readIds.includes(item.id);
                const Icon = item.type === 'comment_added' ? MessageSquare : item.type === 'ticket_created' ? FilePlus2 : RefreshCw;
                return (
                  <li key={item.id}>
                    <Link
                      href={`/tickets/${item.ticketId}`}
                      className={`notification-item${isUnread ? ' is-unread' : ''}`}
                      onClick={() => { markRead([item.id]); setOpen(false); onNavigate?.(); }}
                    >
                      <span className="notification-icon"><Icon size={17} aria-hidden="true" /></span>
                      <span className="notification-content">
                        <strong>{t(labels[item.type] || 'Заявка обновлена')}</strong>
                        <span className="notification-ticket">SD-{String(item.ticketId).padStart(4, '0')} · {item.ticketTitle}</span>
                        <time dateTime={item.createdAt}>{formatDate(item.createdAt, locale, true)}</time>
                      </span>
                      {isUnread && <span className="notification-unread-dot" aria-label={t('Не прочитано')} />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <div className="notification-footer">
            <Link
              href="/tickets?status=NEW"
              className="notification-all-new"
              onClick={() => { setOpen(false); onNavigate?.(); }}
            >
              {t('Все новые заявки')}
            </Link>
            <Link
              href="/notifications"
              className="notification-view-all"
              onClick={() => { setOpen(false); onNavigate?.(); }}
            >
              {t('Посмотреть все уведомления')}
            </Link>
            <p className="notification-footnote">{t('Последние события по доступным вам заявкам')}</p>
          </div>
        </section>
      )}
    </div>
  );
}
