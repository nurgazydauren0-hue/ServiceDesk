'use client';

// Ticket card: the history of changes (TicketEvent) and the author's rating
// of the solution (TicketRating).
import { useState } from 'react';
import {
  CirclePlus,
  Flag,
  Headset,
  History,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Star,
  Tag,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useLanguage } from './language-provider';
import { Message, categoryLabel, priorityLabels, request, statusLabels } from './servicedesk-pages';
import { supportRequestTypes } from './support-requests';
import { showToast } from './toaster';
import { formatDate } from '../lib/date-format.js';
import './ticket-history.css';

export const HISTORY_LIMIT = 50;
const RATEABLE = ['RESOLVED', 'CLOSED'];
export const ratingLabels = {
  1: 'Очень плохо',
  2: 'Плохо',
  3: 'Нормально',
  4: 'Хорошо',
  5: 'Отлично',
};

const eventIcons = {
  CREATED: CirclePlus,
  STATUS_CHANGED: RefreshCw,
  PRIORITY_CHANGED: Flag,
  CATEGORY_CHANGED: Tag,
  ASSIGNEE_CHANGED: UserCheck,
  DETAILS_CHANGED: Pencil,
  PARTICIPANT_JOINED: UserPlus,
  PARTICIPANT_LEFT: UserMinus,
  SUPPORT_REQUESTED: Headset,
  RATED: Star,
};

/** Human-readable line for one history row. */
function eventText(event, t) {
  const label = (map, value) => (map[value] ? t(map[value]) : value || '—');
  const change = (from, to) => ({ from, to });
  switch (event.type) {
    case 'CREATED':
      return t('Заявка создана');
    case 'STATUS_CHANGED':
      return t('Статус: {from} → {to}', change(label(statusLabels, event.fromValue), label(statusLabels, event.toValue)));
    case 'PRIORITY_CHANGED':
      return t('Приоритет: {from} → {to}', change(label(priorityLabels, event.fromValue), label(priorityLabels, event.toValue)));
    case 'CATEGORY_CHANGED':
      return t('Категория: {from} → {to}', change(
        event.fromValue ? categoryLabel(event.fromValue, t) : '—',
        event.toValue ? categoryLabel(event.toValue, t) : '—',
      ));
    case 'ASSIGNEE_CHANGED':
      return t('Исполнитель: {from} → {to}', change(
        event.fromValue || t('не назначен'),
        event.toValue || t('не назначен'),
      ));
    case 'DETAILS_CHANGED':
      return t('Изменены название или описание');
    case 'PARTICIPANT_JOINED':
      return t('Присоединение к заявке («У меня тоже»)');
    case 'PARTICIPANT_LEFT':
      return t('Выход из заявки');
    case 'SUPPORT_REQUESTED':
      return t('Обращение в центр поддержки: {type}', {
        type: supportRequestTypes[event.toValue] ? t(supportRequestTypes[event.toValue].label) : event.toValue,
      });
    case 'RATED':
      return event.fromValue
        ? t('Оценка решения изменена: {from} → {to} из 5', change(event.fromValue, event.toValue))
        : t('Оценка решения: {value} из 5', { value: event.toValue });
    default:
      return event.type;
  }
}

/** Newest first: who changed what and when. */
export function TicketHistory({ events = [] }) {
  const { t, locale } = useLanguage();
  return (
    <section className="panel history-panel" aria-labelledby="history-title">
      <h2 id="history-title">
        <History size={19} /> {t('История изменений')}{' '}
        <span className="count-pill">{events.length.toLocaleString(locale)}</span>
      </h2>
      {events.length ? (
        <ol className="history-list">
          {events.map((event) => {
            const Icon = eventIcons[event.type] || History;
            return (
              <li key={event.id} className={`history-item history-${event.type.toLowerCase().replaceAll('_', '-')}`}>
                <span className="history-icon" aria-hidden="true"><Icon size={14} /></span>
                <div>
                  <p>{eventText(event, t)}</p>
                  <span className="history-meta">
                    {event.actor?.name || t('Пользователь удалён')} · <time dateTime={event.createdAt}>{formatDate(event.createdAt, locale, true)}</time>
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="history-empty">{t('Изменений пока нет.')}</p>
      )}
      {events.length >= HISTORY_LIMIT && (
        <p className="history-note">{t('Показаны последние {count} событий.', { count: HISTORY_LIMIT })}</p>
      )}
    </section>
  );
}

export function StarsView({ value, size = 16 }) {
  const { t } = useLanguage();
  return (
    <span className="rating-stars-view" role="img" aria-label={t('{value} из 5', { value })}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} className={n <= value ? 'is-on' : ''} aria-hidden="true" />
      ))}
    </span>
  );
}

/**
 * The author rates a resolved ticket from 1 to 5. Everyone who sees the ticket
 * sees the rating. A low rating suggests the support center.
 */
export function TicketRatingPanel({ ticket, user, onChanged, onComplain }) {
  const { t, locale } = useLanguage();
  const rating = ticket.rating;
  const isAuthor = ticket.createdById === user.id;
  const rateable = RATEABLE.includes(ticket.status);
  const [editing, setEditing] = useState(false);
  const [score, setScore] = useState(rating?.score || 0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState(rating?.comment || '');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  if (!rating && !rateable) return null;
  const formOpen = isAuthor && rateable && (editing || !rating);
  const shown = hover || score;

  async function submit(event) {
    event.preventDefault();
    if (!score) return;
    setBusy(true);
    setFailure('');
    try {
      await request(`/api/tickets/${ticket.id}/rating`, {
        method: 'PUT',
        body: JSON.stringify({ score, comment }),
      });
      setEditing(false);
      showToast(t('Спасибо! Оценка сохранена.'));
      onChanged();
    } catch (error) {
      setFailure(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel rating-panel" aria-labelledby="rating-title">
      <h2 id="rating-title">
        <Star size={19} /> {t('Оценка решения')}
      </h2>
      {formOpen ? (
        <form onSubmit={submit} className="rating-form">
          <p className="rating-lead">{t('Заявка решена. Насколько вы довольны результатом?')}</p>
          <fieldset className="rating-stars" disabled={busy} onMouseLeave={() => setHover(0)}>
            <legend className="sr-only">{t('Оценка от 1 до 5')}</legend>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className={n <= shown ? 'is-on' : ''} onMouseEnter={() => setHover(n)}>
                <input
                  type="radio"
                  name="score"
                  value={n}
                  className="sr-only"
                  checked={score === n}
                  onChange={() => setScore(n)}
                />
                <Star size={28} aria-hidden="true" />
                <span className="sr-only">{t('{value} из 5', { value: n })}</span>
              </label>
            ))}
            <span className="rating-caption" aria-live="polite">
              {shown ? t(ratingLabels[shown]) : t('Выберите от 1 до 5 звёзд')}
            </span>
          </fieldset>
          <label className="sr-only" htmlFor="rating-comment">{t('Комментарий к оценке')}</label>
          <textarea
            id="rating-comment"
            rows={2}
            maxLength={500}
            value={comment}
            disabled={busy}
            placeholder={t('Комментарий (необязательно): что понравилось или что можно улучшить')}
            onChange={(event) => setComment(event.target.value)}
          />
          <Message>{failure}</Message>
          <div className="form-actions">
            {rating && (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  setScore(rating.score);
                  setComment(rating.comment || '');
                  setFailure('');
                }}
              >
                {t('Отмена')}
              </button>
            )}
            <button className="button primary" disabled={busy || !score}>
              {busy ? <LoaderCircle size={17} className="spin" /> : <Star size={16} />}
              {t('Сохранить оценку')}
            </button>
          </div>
        </form>
      ) : rating ? (
        <div className="rating-view">
          <div className="rating-score">
            <StarsView value={rating.score} size={20} />
            <strong>{t('{value} из 5', { value: rating.score })}</strong>
            <span>· {t(ratingLabels[rating.score])}</span>
          </div>
          {rating.comment && <p className="rating-comment">{rating.comment}</p>}
          <p className="rating-meta">
            {t(isAuthor ? 'Ваша оценка' : 'Оценка автора заявки')} · {formatDate(rating.updatedAt, locale, true)}
          </p>
          {isAuthor && rateable && (
            <button type="button" className="button secondary small" onClick={() => setEditing(true)}>
              <Pencil size={14} /> {t('Изменить оценку')}
            </button>
          )}
          {isAuthor && rating.score <= 2 && (
            <div className="rating-complain">
              <p>{t('Жаль, что решение не устроило. Отправьте заявку в центр поддержки — администратор разберётся.')}</p>
              <button type="button" className="button primary small" onClick={onComplain}>
                <Headset size={15} /> {t('Отправить в центр поддержки')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <p className="rating-empty">{t('Автор ещё не оценил решение.')}</p>
      )}
    </section>
  );
}
