import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSupportPaymentUrl, SITE_CONFIG } from '../../siteConfig';
import { validateSvgSecurity } from '../contentGuard';

describe('Launch Readiness, SEO, Legal & Security Configuration Audit', () => {
  const root = process.cwd();

  it('has complete, brand-clean SITE_CONFIG and PayPal.Me integration without forbidden company/ODR links', () => {
    expect(SITE_CONFIG.siteName).toBe('GlowSTL');
    expect(SITE_CONFIG.siteUrl).toBe('https://glowstl.de');
    expect(SITE_CONFIG.githubRepoUrl).toBe('https://github.com/BrotherOO/GlowSTL');
    expect(SITE_CONFIG.support.paypalMeHandle).toBe('DavidDubinskiy');
    expect(SITE_CONFIG.support.paypalMeDirectUrl).toBe('https://paypal.me/DavidDubinskiy');
    expect(buildSupportPaymentUrl(5)).toBe('https://www.paypal.com/paypalme/DavidDubinskiy/5EUR');
    expect(SITE_CONFIG.legal.operatorName).toBe('David Dubinski');
    expect(SITE_CONFIG.legal.email).toBe('d.dubinski@outlook.de');
    expect(SITE_CONFIG.legal.portfolioUrl).toBe('https://david-dubinski.de');

    // Ensure strict business separation & no abolished EU ODR platform links anywhere in src/
    const legalModalSrc = fs.readFileSync(
      path.join(root, 'src/components/LegalModal.tsx'),
      'utf8'
    );
    expect(legalModalSrc.toLowerCase()).not.toContain('getamaze');
    expect(legalModalSrc.toLowerCase()).not.toContain('ec.europa.eu/consumers/odr');
    expect(legalModalSrc).toContain('§ 5 DDG');
    expect(legalModalSrc).toContain('TDDDG');
    expect(legalModalSrc).toContain('Data Privacy Framework');
  });

  it('has valid JSON-LD structured data, canonical URL, hreflang, and PNG Open Graph card in index.html', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    expect(html).toContain('<link rel="canonical" href="https://glowstl.de/" />');
    expect(html).toContain('content="https://glowstl.de/og-preview.png"');
    expect(html).toContain('href="/site.webmanifest"');

    const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(ldMatch).not.toBeNull();
    const parsed = JSON.parse(ldMatch![1]);
    expect(Array.isArray(parsed['@graph'])).toBe(true);
    expect(parsed['@graph'].some((n: { '@type': string }) => n['@type'] === 'WebApplication')).toBe(
      true
    );
    expect(parsed['@graph'].some((n: { '@type': string }) => n['@type'] === 'FAQPage')).toBe(true);
  });

  it('enforces CSP, HSTS, X-Frame-Options, and SPA rewrites in vercel.json', () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
    const headerList: { key: string; value: string }[] = vercel.headers[0].headers;
    const keys = headerList.map((h) => h.key);
    expect(keys).toContain('Content-Security-Policy');
    expect(keys).toContain('Strict-Transport-Security');
    expect(keys).toContain('X-Frame-Options');
    expect(keys).toContain('X-Content-Type-Options');
    expect(Array.isArray(vercel.rewrites)).toBe(true);
  });

  it('blocks XML Entity Expansion (Billion Laughs) in SVG uploads', () => {
    const xxeSvg =
      '<!DOCTYPE svg [<!ENTITY lol "lololololol">]><svg xmlns="http://www.w3.org/2000/svg"><text>&lol;</text></svg>';
    expect(validateSvgSecurity(xxeSvg, 'bomb.svg').allowed).toBe(false);
  });

  it('ships all required public SEO, icon, and full verbatim font license files', () => {
    const requiredFiles = [
      'LICENSE',
      'README.md',
      'THIRD_PARTY_FONT_LICENSES.md',
      'public/favicon.svg',
      'public/favicon-192.png',
      'public/apple-touch-icon.png',
      'public/logo.svg',
      'public/og-preview.png',
      'public/robots.txt',
      'public/sitemap.xml',
      'public/site.webmanifest',
      'public/FONT_LICENSES.txt',
    ];
    for (const rel of requiredFiles) {
      const full = path.join(root, rel);
      expect(fs.existsSync(full), `Missing file: ${rel}`).toBe(true);
      expect(fs.statSync(full).size, `Empty file: ${rel}`).toBeGreaterThan(20);
    }

    const fontLicenseDoc = fs.readFileSync(path.join(root, 'THIRD_PARTY_FONT_LICENSES.md'), 'utf8');
    expect(fontLicenseDoc).toContain('SIL OPEN FONT LICENSE Version 1.1');
    expect(fontLicenseDoc).not.toContain('LED Sign Studio');
  });
});
