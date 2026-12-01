let runtimeLanguage: string | undefined;
let lastLanguage = '';
let lastLocale = '';

/**
 * Resolve the language explicitly: Chromium can use default Unicode casing for
 * ASCII strings even when its implicit locale is Turkish or Azerbaijani.
 * Case mapping depends on the primary language, not its region. Reuse the
 * short language tag to avoid parsing a full locale for every filtered cell.
 */
export function getFilterLocale(): string {
  const language = (typeof navigator !== 'undefined' && navigator.language) ||
    (runtimeLanguage ??= new Intl.DateTimeFormat().resolvedOptions().locale);
  if (language !== lastLanguage) {
    lastLanguage = language;
    lastLocale = language.split('-', 1)[0];
  }
  return lastLocale;
}
