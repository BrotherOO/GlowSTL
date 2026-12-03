import type { SafetyCheckResult } from './security/contentGuard';

export type Lang = 'de' | 'en';

const STORAGE_KEY = 'glowstl_lang';

export function detectInitialLang(): Lang {
  if (typeof window === 'undefined') return 'de';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'de' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors in strict privacy browsers
  }
  const nav = (window.navigator?.language || 'de').toLowerCase();
  return nav.startsWith('de') ? 'de' : 'en';
}

export function persistLang(lang: Lang): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.title =
      lang === 'de'
        ? 'GlowSTL — Kostenloser 3D-Druck LED-Namenslampen & Leuchtschild Generator (STL)'
        : 'GlowSTL — Free 3D Printable LED Name Lamp & Sign STL Generator';
  }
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
      return 'Die Datei überschreitet die maximal erlaubte Dateigröße.';
    case 'unsafe_svg':
      return 'Die SVG-Datei enthält unerlaubte Skripte, externe Verweise oder zu viele Elemente.';
    case 'invalid_file':
    default:
      return 'Ungültiges oder nicht unterstütztes Dateiformat.';
  }
}
