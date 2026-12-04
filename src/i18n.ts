import type { SafetyCheckResult } from './security/contentGuard';

export type Lang = 'de' | 'en';

const STORAGE_KEY = 'glowstl_lang';

export function detectInitialLang(): Lang {
  if (typeof document !== 'undefined') {
    // Dedicated /en/ route always boots in English unless manually toggled in-session
    if (document.documentElement.dataset?.defaultLang === 'en') {
      return 'en';
    }
  }
  if (typeof window === 'undefined') return 'de';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'de' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors in strict privacy browsers
  }
  // Canonical German root (/) defaults to 'de' so headless crawlers (en-US) never flip DE title/lang
  if (typeof document !== 'undefined' && document.documentElement.dataset?.defaultLang === 'de') {
    return 'de';
  }
  const nav = (window.navigator?.language || 'de').toLowerCase();
  return nav.startsWith('de') ? 'de' : 'en';
}

export function syncDocumentLang(lang: Lang): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.title =
      lang === 'de'
        ? 'GlowSTL: 3D-Druck Leuchtschild & Name STL kostenlos'
        : 'Free 3D Print LED Name Lamp & Sign STL | GlowSTL';
  }
}

export function persistLang(lang: Lang): void {
  syncDocumentLang(lang);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Ignore storage errors
    }
  }
}

export function getSafetyErrorMessage(
  code: SafetyCheckResult['reasonCode'],
  lang: Lang
): string {
  if (lang === 'en') {
    switch (code) {
      case 'blocked_text':
        return 'This text contains prohibited, extremist, or offensive terms and cannot be generated.';
      case 'blocked_symbol':
        return 'Prohibited or unconstitutional symbols are strictly blocked on this platform.';
      case 'file_too_large':
        return 'File exceeds the maximum allowed upload size.';
      case 'unsafe_svg':
        return 'SVG file contains disallowed scripts, external references, or excessive complexity.';
      case 'invalid_file':
      default:
        return 'Invalid or unsupported file format.';
    }
  }

  switch (code) {
    case 'blocked_text':
      return 'Dieser Text enthält gesperrte, verfassungsfeindliche oder beleidigende Begriffe und wird nicht generiert.';
    case 'blocked_symbol':
      return 'Verbotene oder verfassungsfeindliche Symbole (§ 86a StGB) sind in diesem Generator strikt gesperrt.';
    case 'file_too_large':
      return 'Die Datei überschreitet die maximal zulässige Dateigröße.';
    case 'unsafe_svg':
      return 'Die SVG-Datei enthält unzulässige Skripte, externe Verweise oder zu viele Knoten.';
    case 'invalid_file':
    default:
      return 'Ungültiges oder nicht unterstütztes Dateiformat.';
  }
}
