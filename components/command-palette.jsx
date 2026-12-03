'use client';

// Quick search (Ctrl+K / Cmd+K): jump to a section or a ticket from any page.
// Tickets come from GET /api/tickets?q=…, so the server applies the same role rules as the list.
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, CornerDownLeft, LoaderCircle, Search, Ticket } from 'lucide-react';
import { useLanguage } from './language-provider';
import './command-palette.css';

const ticketCode = (id) => `SD-${String(id).padStart(4, '0')}`;

export function CommandPaletteButton({ onOpen }) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      className="palette-trigger"
      onClick={onOpen}
      aria-label={t('Быстрый поиск')}
      aria-keyshortcuts="Control+K"
      title={t('Быстрый поиск (Ctrl+K)')}
    >
      <Search size={16} aria-hidden="true" />
      <span className="palette-trigger-text">{t('Поиск')}</span>
    </button>
  );
}

export default function CommandPalette({ open, onClose, pages, onNavigate }) {
  const { t } = useLanguage();
  const router = useRouter();
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery('');
      setTickets([]);
      setActive(0);
      dialog.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && dialog.open) dialog.close();
  }, [open]);

  // Ticket search, debounced; an old response never overwrites a newer query.
  useEffect(() => {
    const text = query.trim();
    if (!open || !text) {
      setTickets([]);
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/tickets?${new URLSearchParams({ q: text, pageSize: '6' })}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = response.ok ? await response.json() : { tickets: [] };
        setTickets(data.tickets || []);
      } catch {
        if (!controller.signal.aborted) setTickets([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open]);

  const needle = query.trim().toLocaleLowerCase();
  const pageItems = pages
    .map((page) => ({ ...page, title: t(page.label) }))
    .filter((page) => !needle || page.title.toLocaleLowerCase().includes(needle));
  const items = [
    ...pageItems.map((page) => ({ key: page.href, href: page.href, kind: 'page', title: page.title })),
    ...tickets.map((ticket) => ({
      key: `ticket-${ticket.id}`,
      href: `/tickets/${ticket.id}`,
      kind: 'ticket',
      title: ticket.title,
      code: ticketCode(ticket.id),
    })),
  ];
  const current = Math.min(active, Math.max(0, items.length - 1));

  function go(item) {
    if (!item) return;
    onClose();
    onNavigate?.();
    router.push(item.href);
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!items.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(items[current]);
    }
  }

  useEffect(() => {
    dialogRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current, items.length]);

  const listId = 'palette-results';
  const renderItem = (item, index) => (
    <li
      key={item.key}
      id={`palette-item-${index}`}
      role="option"
      aria-selected={index === current}
      className={`palette-item${index === current ? ' is-active' : ''}`}
      onMouseMove={() => setActive(index)}
      onClick={() => go(item)}
    >
      {item.kind === 'ticket' ? <Ticket size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
      {item.code && <span className="ticket-id">{item.code}</span>}
      <span className="palette-item-title">{item.title}</span>
      {index === current && <CornerDownLeft size={14} className="palette-enter" aria-hidden="true" />}
    </li>
  );

  return (
    <dialog
      ref={dialogRef}
      className="palette"
      aria-label={t('Быстрый поиск')}
      onClose={onClose}
      onClick={(event) => { if (event.target === dialogRef.current) onClose(); }}
    >
      <div className="palette-search">
        <Search size={18} aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => { setQuery(event.target.value); setActive(0); }}
          onKeyDown={onKeyDown}
          placeholder={t('Найти заявку или раздел…')}
          aria-label={t('Найти заявку или раздел…')}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={items.length ? `palette-item-${current}` : undefined}
          autoComplete="off"
        />
        {loading && <LoaderCircle size={16} className="spin" aria-hidden="true" />}
      </div>
      <ul className="palette-results" id={listId} role="listbox" aria-label={t('Результаты поиска')}>
        {pageItems.length > 0 && <li className="palette-group" role="presentation">{t('Разделы')}</li>}
        {items.slice(0, pageItems.length).map((item, index) => renderItem(item, index))}
        {tickets.length > 0 && <li className="palette-group" role="presentation">{t('Заявки')}</li>}
        {items.slice(pageItems.length).map((item, index) => renderItem(item, index + pageItems.length))}
        {!items.length && !loading && <li className="palette-empty" role="presentation">{t('Ничего не найдено')}</li>}
      </ul>
      <p className="palette-hint">{t('↑↓ — выбор, Enter — открыть, Esc — закрыть')}</p>
    </dialog>
  );
}
