import { commonMessages } from './i18n-common.js';
import { deskMessages } from './i18n-desk.js';
import { settingsMessages } from './i18n-settings.js';
import { shellMessages } from './i18n-shell.js';
import { notificationMessages } from './i18n-notifications.js';
import { ticketFilterMessages } from './i18n-ticket-filters.js';
import { ticketColumnMessages } from './i18n-ticket-columns.js';
import { dashboardLinkMessages } from './i18n-dashboard-links.js';
import { localPreferenceMessages } from './i18n-local-preferences.js';
import { draftMessages } from './i18n-drafts.js';
import { favoriteMessages } from './i18n-favorites.js';
import { trendPeriodMessages } from './i18n-trend-periods.js';
import { adminMessages } from './i18n-admin.js';
import { supportMessages } from './i18n-support.js';
import { historyMessages } from './i18n-history.js';
import { peopleMessages } from './i18n-people.js';

export const LANGUAGE_COOKIE = 'servicedesk-language';
export const languages = [
  { locale: 'kk', code: 'KZ', name: 'Қазақша' },
  { locale: 'ru', code: 'RU', name: 'Русский' },
  { locale: 'en', code: 'EN', name: 'English' },
];

export function normalizeLocale(value) {
  return languages.some(({ locale }) => locale === value) ? value : 'ru';
}

const messages = Object.assign(Object.create(null), shellMessages, settingsMessages, deskMessages, commonMessages, notificationMessages, ticketFilterMessages, ticketColumnMessages, dashboardLinkMessages, localPreferenceMessages, draftMessages, favoriteMessages, trendPeriodMessages, adminMessages, supportMessages, historyMessages, peopleMessages);

export function createTranslator(locale) {
  return (source, values) => {
    const variants = messages[source];
    const message = locale === 'ru' ? source : variants?.[locale === 'kk' ? 0 : 1] ?? source;
    return values
      ? message.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match)
      : message;
  };
}
