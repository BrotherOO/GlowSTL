/**
 * Zentrale Projekt- & Impressums-Konfiguration für GLOWSTL (GitHub + Vercel)
 * ==========================================================================
 * Privat / eigenständig geführt von David Dubinski (getrennt von sonstigen Unternehmen).
 */
export const SITE_CONFIG = {
  /** Öffentlicher Projektname (Wort-Bild-Marke GlowSTL) */
  siteName: 'GlowSTL',

  /** Öffentliche Domain (ohne Schrägstrich am Ende) */
  siteUrl: 'https://glowstl.de',

  /** Öffentliches GitHub-Repository (Open Source) */
  githubRepoUrl: 'https://github.com/BrotherOO/GlowSTL',

  /**
   * Freiwillige Unterstützungs-Optionen (Kaffeekasse / Trinkgeld) im Download-Dialog & in der README.txt
   * Rechtssicher formuliert als freiwilliges Trinkgeld an den Entwickler.
   */
  support: {
    /** Offizieller PayPal.Me-Handle: https://paypal.me/DavidDubinskiy */
    paypalMeHandle: 'DavidDubinskiy',

    /** Direkte Kurz-URL für Text-/README-Verweise */
    paypalMeDirectUrl: 'https://paypal.me/DavidDubinskiy',

    /** Optional: Alternativer Ko-fi- oder BuyMeACoffee-Link */
    kofiUrl: '',

    /** Vorauswählbare Beträge in Euro */
    presetAmountsEur: [1, 5, 10] as const,

    /** Standardmäßig markierter Betrag in Euro */
    defaultAmountEur: 5,

    /** Wartezeit beim allerersten Download in Sekunden */
    firstDownloadCountdownSec: 3,
  },

  /**
   * Pflichtangaben nach § 5 DDG & § 18 Abs. 2 MStV
   */
  legal: {
    operatorName: 'David Dubinski',
    street: 'Willbecker Straße 77',
    postalCity: '40699 Erkrath',
    country: 'Deutschland',
    email: 'd.dubinski@outlook.de',
    portfolioUrl: 'https://david-dubinski.de',
    hostingProvider: 'Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, USA',
  },
} as const;

export function buildSupportPaymentUrl(amountEur: number): string {
  const cleanAmount = Math.max(1, Math.min(500, Math.round(amountEur * 100) / 100));
  const handle = SITE_CONFIG.support.paypalMeHandle.trim().replace(/^@/, '');
  if (handle) {
    return `https://www.paypal.com/paypalme/${encodeURIComponent(handle)}/${cleanAmount}EUR`;
  }
  if (SITE_CONFIG.support.kofiUrl.trim()) {
    return SITE_CONFIG.support.kofiUrl.trim();
  }
  return SITE_CONFIG.legal.portfolioUrl;
}
