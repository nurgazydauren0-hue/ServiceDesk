'use client';

import { Check, Languages, Moon, Palette, Sun } from 'lucide-react';
import { LanguageSwitcher, useLanguage } from './language-provider';
import { useTheme } from './theme-provider';
import { WorkspacePreferencesSettings } from './workspace-preferences';
import AccountSettings from './account-settings';

const themes = [
  { value: 'light', label: 'Светлая', description: 'Чистый светлый фон и мягкие оттенки.', Icon: Sun },
  { value: 'dark', label: 'Тёмная', description: 'Глубокие цвета для спокойной работы.', Icon: Moon },
];

export default function SettingsPage() {
  const { t } = useLanguage();
  const { theme, setTheme } = useTheme();

  return (
    <div className="settings-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t('ВАШЕ РАБОЧЕЕ ПРОСТРАНСТВО')}</p>
          <h1>{t('Настройки')}</h1>
          <p>{t('Ваши личные данные, безопасность и внешний вид ServiceDesk.')}</p>
        </div>
      </div>

      <AccountSettings />

      <section className="panel theme-settings language-settings" aria-labelledby="language-title">
        <div className="theme-settings-heading">
          <span className="section-icon"><Languages size={21} /></span>
          <div>
            <h2 id="language-title">{t('Язык интерфейса')}</h2>
            <p>{t('Выберите язык, на котором будет работать ServiceDesk.')}</p>
          </div>
        </div>
        <LanguageSwitcher />
        <p className="theme-settings-note">{t('Язык сохраняется автоматически в этом браузере.')}</p>
      </section>

      <section className="panel theme-settings" aria-labelledby="appearance-title">
        <div className="theme-settings-heading">
          <span className="section-icon"><Palette size={21} /></span>
          <div>
            <h2 id="appearance-title">{t('Внешний вид')}</h2>
            <p>{t('Выберите тему оформления интерфейса.')}</p>
          </div>
        </div>

        <fieldset className="theme-choices">
          <legend className="sr-only">{t('Тема оформления')}</legend>
          {themes.map(({ value, label, description, Icon }) => (
            <label className="theme-choice" key={value}>
              <input
                className="theme-choice-input sr-only"
                type="radio"
                name="appearance-theme"
                value={value}
                checked={theme === value}
                onChange={() => setTheme(value)}
              />
              <span className="theme-choice-card">
                <span className={`theme-preview theme-preview-${value}`} aria-hidden="true">
                  <span className="theme-preview-sidebar">
                    <span className="theme-preview-brand" />
                    <span className="theme-preview-nav active" />
                    <span className="theme-preview-nav" />
                    <span className="theme-preview-nav" />
                  </span>
                  <span className="theme-preview-main">
                    <span className="theme-preview-topbar"><i /></span>
                    <span className="theme-preview-content">
                      <span className="theme-preview-title" />
                      <span className="theme-preview-stats"><i /><i /><i /></span>
                      <span className="theme-preview-panel"><i /><i /><i /></span>
                    </span>
                  </span>
                </span>
                <span className="theme-choice-label">
                  <Icon size={18} />
                  <strong>{t(label)}</strong>
                  <span className="theme-choice-check" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
                </span>
                <span className="theme-choice-description">{t(description)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="theme-settings-note">{t('Тема сохраняется автоматически в этом браузере.')}</p>
      </section>
      <WorkspacePreferencesSettings />
    </div>
  );
}
