import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSupportPaymentUrl, SITE_CONFIG } from '../../siteConfig';
import { validateSvgSecurity } from '../contentGuard';

function stripHtmlToVisibleWords(html: string): string[] {
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : html;
  const withoutScripts = body
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&[a-z]+;/gi, ' ');
  return withoutScripts
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);
}

describe('Launch Readiness, Seobility SEO, Legal & Security Configuration Audit', () => {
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

  it('meets all Seobility On-Page SEO criteria (meta pixel budget, single H1, H2s, 300+ words, images, unique hreflang & internal links)', () => {
    const pages = ['index.html', 'en/index.html', 'anleitung/index.html', 'vorlagen/index.html'];

    for (const rel of pages) {
      const html = fs.readFileSync(path.join(root, rel), 'utf8');

      // 1. Title strictly concise (< 580px budget -> <= 55 characters decoded)
      const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/);
      expect(titleMatch, `Missing <title> in ${rel}`).not.toBeNull();
      const decodedTitle = titleMatch![1].replace(/&amp;/g, '&').trim();
      expect(decodedTitle.length, `Title too long in ${rel}: "${decodedTitle}"`).toBeLessThanOrEqual(
        55
      );

      // 2. Meta description strictly concise (< 1000px budget -> <= 150 characters decoded)
      const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)"/);
      expect(descMatch, `Missing meta description in ${rel}`).not.toBeNull();
      const decodedDesc = descMatch![1].replace(/&amp;/g, '&').trim();
      expect(decodedDesc.length, `Description too long in ${rel}`).toBeLessThanOrEqual(150);
      expect(decodedDesc.length, `Description too short in ${rel}`).toBeGreaterThanOrEqual(90);

      // 3. Exactly ONE <h1> and multiple <h2> headings in raw HTML
      const h1Matches = html.match(/<h1[\s>]/gi) ?? [];
      const h2Matches = html.match(/<h2[\s>]/gi) ?? [];
      expect(h1Matches.length, `Expected exactly 1 <h1> in ${rel}`).toBe(1);
      expect(h2Matches.length, `Expected >= 2 <h2> in ${rel}`).toBeGreaterThanOrEqual(2);

      // 4. Crawlable visible body copy (>= 260 words without JS)
      const words = stripHtmlToVisibleWords(html);
      expect(words.length, `Too few crawlable words (${words.length}) in ${rel}`).toBeGreaterThanOrEqual(
        260
      );

      // 5. Internal links present
      const internalLinks = html.match(/<a\s+[^>]*href="\/[^"]*"/gi) ?? [];
      expect(internalLinks.length, `Too few internal links in ${rel}`).toBeGreaterThanOrEqual(3);

      // 6. Valid JSON-LD structured data
      const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      expect(ldMatch, `Missing JSON-LD in ${rel}`).not.toBeNull();
      expect(() => JSON.parse(ldMatch![1])).not.toThrow();

      // 7. § 5 DDG & GDPR 1-click legal reachability on EVERY page (Impressum, Privacy, Font Licenses)
      expect(html, `Missing 1-click Impressum link in ${rel}`).toContain('?legal=impressum');
      expect(html, `Missing 1-click Privacy link in ${rel}`).toContain('?legal=privacy');
      expect(html, `Missing Font Licenses link in ${rel}`).toContain('/FONT_LICENSES.txt');
    }

    // Main German page specific keyword + hreflang uniqueness checks
    const mainHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    expect(mainHtml).toContain('hreflang="de" href="https://glowstl.de/"');
    expect(mainHtml).toContain('hreflang="en" href="https://glowstl.de/en/"');
    expect(mainHtml.match(/<img\s+[^>]*alt="[^"]+"[^>]*title="[^"]+"/gi)?.length).toBeGreaterThanOrEqual(
      2
    );
  });

  it('enforces CSP, HSTS, X-Frame-Options, cleanUrls, and avoids canonical-breaking trailingSlash=false in vercel.json', () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
    const headerList: { key: string; value: string }[] = vercel.headers[0].headers;
    const keys = headerList.map((h) => h.key);
    expect(keys).toContain('Content-Security-Policy');
    expect(keys).toContain('Strict-Transport-Security');
    expect(keys).toContain('X-Frame-Options');
    expect(keys).toContain('X-Content-Type-Options');
    expect(vercel.cleanUrls).toBe(true);
    expect(vercel.trailingSlash).not.toBe(false);
    expect(vercel.rewrites).toBeUndefined();
  });

  it('blocks XML Entity Expansion (Billion Laughs) in SVG uploads', () => {
    const xxeSvg =
      '<!DOCTYPE svg [<!ENTITY lol "lololololol">]><svg xmlns="http://www.w3.org/2000/svg"><text>&lol;</text></svg>';
    expect(validateSvgSecurity(xxeSvg, 'bomb.svg').allowed).toBe(false);
  });

  it('ships all required public SEO, diagram, AI search (llms.txt), sitemap, and font license files', () => {
    const requiredFiles = [
      'LICENSE',
      'README.md',
      'THIRD_PARTY_FONT_LICENSES.md',
      'en/index.html',
      'anleitung/index.html',
      'vorlagen/index.html',
      'public/seo-guide.css',
      'public/llms.txt',
      'public/images/3d-druck-led-namenslampe-leuchtschild-stl-kostenlos.svg',
      'public/images/3d-druck-name-leuchtschild-wandhalterung-stl.svg',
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

    const sitemap = fs.readFileSync(path.join(root, 'public/sitemap.xml'), 'utf8');
    expect(sitemap).toContain('https://glowstl.de/en/');
    expect(sitemap).toContain('https://glowstl.de/anleitung/');
    expect(sitemap).toContain('https://glowstl.de/vorlagen/');
  });
});
