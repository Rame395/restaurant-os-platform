export const SUPPORTED_LOCALES = ['en', 'ja', 'zh', 'th'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const LOCALE_TO_INTL: Record<AppLocale, string> = {
  en: 'en-GB',
  ja: 'ja-JP',
  zh: 'zh-CN',
  th: 'th-TH-u-ca-gregory',
};
