import React, { useEffect } from 'react';
import { ExternalLink, Scale, Shield, Sparkles, X } from 'lucide-react';
import type { Lang } from '../i18n';
import { SITE_CONFIG } from '../siteConfig';
import { BUILTIN_FONTS } from '../vectorize/fontVector';

export type LegalTab = 'faq' | 'impressum' | 'privacy' | 'licenses';

interface LegalModalProps {
  isOpen: boolean;
  activeTab: LegalTab;
  lang: Lang;
  onSelectTab: (tab: LegalTab) => void;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  isOpen,
  activeTab,
  lang,
  onSelectTab,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isDE = lang === 'de';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card legal-modal-card"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>
            {activeTab === 'faq' && (isDE ? 'Funktionsweise & FAQ' : 'How It Works & FAQ')}
            {activeTab === 'impressum' && (isDE ? 'Impressum (§ 5 DDG)' : 'Legal Notice (Impressum)')}
            {activeTab === 'privacy' && (isDE ? 'Datenschutzerklärung' : 'Privacy Policy (GDPR)')}
            {activeTab === 'licenses' &&
              (isDE ? 'Open-Source- & Schriftlizenzen' : 'Open-Source & Font Licenses')}
          </h2>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label={isDE ? 'Schließen' : 'Close'}
          >
            <X size={18} />
          </button>
        </div>

        <div className="legal-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'faq'}
            className={`filter-pill ${activeTab === 'faq' ? 'active' : ''}`}
            onClick={() => onSelectTab('faq')}
          >
            <Sparkles size={13} />
            <span>{isDE ? 'Anleitung & FAQ' : 'Guide & FAQ'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'impressum'}
            className={`filter-pill ${activeTab === 'impressum' ? 'active' : ''}`}
            onClick={() => onSelectTab('impressum')}
          >
            <Scale size={13} />
            <span>{isDE ? 'Impressum' : 'Legal Notice'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'privacy'}
            className={`filter-pill ${activeTab === 'privacy' ? 'active' : ''}`}
            onClick={() => onSelectTab('privacy')}
          >
            <Shield size={13} />
            <span>{isDE ? 'Datenschutz' : 'Privacy'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'licenses'}
            className={`filter-pill ${activeTab === 'licenses' ? 'active' : ''}`}
            onClick={() => onSelectTab('licenses')}
          >
            <span>{isDE ? 'Schrift- & Code-Lizenzen' : 'Font & Code Licenses'}</span>
          </button>
        </div>

        <div className="legal-scroll-body">
          {activeTab === 'faq' && (
            <div className="legal-prose">
              {isDE ? (
                <>
                  <h3>Vollautomatischer 3D-LED-Namenslampen &amp; Leuchtschild-Generator</h3>
                  <p>
                    Mit <strong>{SITE_CONFIG.siteName}</strong> erstellst du in wenigen Sekunden
                    druckfertige 3D-Modelle (<code>.stl</code> &amp; <code>.zip</code>) für
                    zweiteilige LED-Namenslampen, Kinderzimmer-Lichter und Deko-Schilder — komplett
                    kostenlos und ohne CAD-Vorkenntnisse.
                  </p>
                  <div className="modal-steps">
                    <div>
                      <strong>1. Steck- &amp; Klebebuchstaben (ohne manuelle CAD-Nacharbeit)</strong>
                      <p>
                        Jeder Buchstabe wird automatisch als einzelnes druckbares Modul mit flacher
                        Standlinie, passgenauen Klebetaschen (0,15 mm Spiel), 1,5 mm erhöhten
                        LED-Durchführungen, Reihenfolge-Zahlen (1, 2, 3…) und versenkten
                        Schlüsselloch-Wandhaltern berechnet.
                      </p>
                    </div>
                    <div>
                      <strong>2. Zweiteiliges Gehäuse- + Diffusor-System</strong>
                      <p>
                        Das farbige Gehäuse (z. B. PETG oder PLA) nimmt einen 5V-USB-LED-Streifen
                        auf. Der 0,4 mm dünne weiße Leucht-Deckel rastet auf der Innenstufe ein und
                        streut das Licht gleichmäßig.
                      </p>
                    </div>
                    <div>
                      <strong>3. 100 % lokal im Browser</strong>
                      <p>
                        Eigene Bilder (PNG, JPG, WebP), SVGs und Schriftdateien (.ttf, .otf, .woff)
                        werden ausschließlich lokal im Arbeitsspeicher deines Browsers verarbeitet
                        und niemals auf einen Server übertragen.
                      </p>
                    </div>
                    <div>
                      <strong>4. Kostenlos &amp; Open Source unterstützen</strong>
                      <p>
                        Wenn dir {SITE_CONFIG.siteName} Zeit und CAD-Arbeit gespart hat, kannst du
                        das Projekt jederzeit freiwillig mit einem Kaffee unterstützen:{' '}
                        <a
                          href={SITE_CONFIG.support.paypalMeDirectUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-ext-link"
                        >
                          paypal.me/{SITE_CONFIG.support.paypalMeHandle} <ExternalLink size={11} />
                        </a>
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <h3>Automated 3D Printable LED Name Lamp &amp; Sign Generator</h3>
                  <p>
                    <strong>{SITE_CONFIG.siteName}</strong> generates support-free 3D models (
                    <code>.stl</code> &amp; batch <code>.zip</code>) for two-part LED name lamps,
                    room lights, and custom icons in seconds — free and open source.
                  </p>
                  <div className="modal-steps">
                    <div>
                      <strong>1. Interlocking Modular Letters (Zero Manual CAD Work)</strong>
                      <p>
                        Every letter is automatically aligned to stand flat, cut with 0.15 mm
                        clearance glue pockets, linked via 1.5 mm elevated internal LED strip
                        tunnels, numbered (1, 2, 3…), and fitted with recessed keyhole wall mounts.
                      </p>
                    </div>
                    <div>
                      <strong>2. Snap-Fit Housing + Diffuser Cover</strong>
                      <p>
                        Print the housing in your chosen color (PETG/PLA) and the 0.4 mm snap-in
                        diffuser face in matte white for smooth 5V USB LED illumination.
                      </p>
                    </div>
                    <div>
                      <strong>3. 100% Local In-Browser Processing</strong>
                      <p>
                        Selected images, SVGs, and font files never leave your device — zero server
                        uploads, zero accounts required.
                      </p>
                    </div>
                    <div>
                      <strong>4. Support Free Open-Source Development</strong>
                      <p>
                        If {SITE_CONFIG.siteName} saved you manual CAD work, you can optionally buy
                        the developer a coffee via{' '}
                        <a
                          href={SITE_CONFIG.support.paypalMeDirectUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-ext-link"
                        >
                          paypal.me/{SITE_CONFIG.support.paypalMeHandle} <ExternalLink size={11} />
                        </a>
                        .
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'impressum' && (
            <div className="legal-prose">
              <h3>{isDE ? 'Angaben gemäß § 5 DDG' : 'Information pursuant to § 5 DDG (Germany)'}</h3>
              <p>
                <strong>{SITE_CONFIG.legal.operatorName}</strong>
                <br />
                {SITE_CONFIG.legal.street}
                <br />
                {SITE_CONFIG.legal.postalCity}
                <br />
                {SITE_CONFIG.legal.country}
              </p>

              <h3>{isDE ? 'Kontakt' : 'Contact'}</h3>
              <p>
                E-Mail:{' '}
                <a href={`mailto:${SITE_CONFIG.legal.email}`} className="inline-ext-link">
                  {SITE_CONFIG.legal.email}
                </a>
                <br />
                Portfolio:{' '}
                <a
                  href={SITE_CONFIG.legal.portfolioUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-ext-link"
                >
                  david-dubinski.de <ExternalLink size={11} />
                </a>
              </p>

              <h3>
                {isDE
                  ? 'Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV'
                  : 'Responsible for Content (§ 18 (2) MStV)'}
              </h3>
              <p>
                {SITE_CONFIG.legal.operatorName}, {SITE_CONFIG.legal.street},{' '}
                {SITE_CONFIG.legal.postalCity}
              </p>

              <h3>
                {isDE
                  ? 'Verbraucherstreitbeilegung (§ 36 VSBG)'
                  : 'Consumer Dispute Resolution (§ 36 VSBG)'}
              </h3>
              <p>
                {isDE
                  ? 'Wir sind nicht bereit oder verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.'
                  : 'We are neither willing nor obliged to participate in dispute resolution proceedings before a consumer arbitration board.'}
              </p>

              <h3>
                {isDE
                  ? 'Haftungs-, Urheber- & Sicherheitshinweis'
                  : 'Disclaimer, IP Rights & Low-Voltage Safety Notice'}
              </h3>
              <p>
                {isDE
                  ? 'Dieses kostenlose Open-Source-Werkzeug wird unentgeltlich und ohne Gewährleistung auf Druckbarkeit, Maßhaltigkeit oder Eignung für einen bestimmten Zweck bereitgestellt. Für den Eigenbau beleuchteter 3D-Druck-Objekte dürfen ausschließlich geprüfte Schutzkleinspannungs-Leuchtmittel (z. B. 5 V USB / SELV) mit geringer Wärmeentwicklung eingesetzt werden; Materialwahl (z. B. wärmebeständiges PETG), elektrische Sicherheit und ausreichende Wärmeabfuhr liegen in der alleinigen Verantwortung des jeweiligen Nutzers. Nutzer sind selbst dafür verantwortlich, bei eigenen Texten, hochgeladenen Bildern, SVGs oder Schriftdateien keine Urheber-, Marken- oder Persönlichkeitsrechte Dritter zu verletzen. Die Erzeugung verfassungsfeindlicher Kennzeichen (§ 86a StGB) oder rechtswidriger Inhalte ist strikt untersagt.'
                  : 'This free open-source generator is provided free of charge "as is" without warranty of any kind. Builders must only use certified low-voltage LEDs (e.g., 5V USB SELV) with minimal heat generation and bear sole responsibility for heat-appropriate filament selection, thermal clearance, and electrical safety. Users bear sole responsibility for ensuring custom texts, uploaded images, SVGs, or font files do not infringe third-party copyrights or trademarks. Generating unconstitutional or unlawful designs is strictly prohibited.'}
              </p>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="legal-prose">
              <h3>
                {isDE
                  ? '1. Verantwortlicher'
                  : '1. Controller'}
              </h3>
              <p>
                {SITE_CONFIG.legal.operatorName}, {SITE_CONFIG.legal.street},{' '}
                {SITE_CONFIG.legal.postalCity} — E-Mail: {SITE_CONFIG.legal.email}
              </p>

              <h3>
                {isDE
                  ? '2. 100 % lokale Verarbeitung deiner Eingaben & Dateien'
                  : '2. 100% Local In-Browser Processing'}
              </h3>
              <p>
                {isDE
                  ? 'Sämtliche eingegebenen Texte sowie von dir ausgewählte Bilder (PNG/JPG/WebP/BMP), SVG-Grafiken und Schriftdateien (.ttf/.otf/.woff) werden ausschließlich lokal im Arbeitsspeicher deines Endgeräts verarbeitet. Es erfolgt keine Übertragung oder Speicherung dieser Dateien auf unseren Servern.'
                  : 'All entered text as well as selected images, SVG files, and font files are processed strictly locally in your device memory. None of your files are transmitted to or stored on our servers.'}
              </p>

              <h3>
                {isDE
                  ? '3. Keine Tracking-Cookies, lokaler Speicher (§ 25 Abs. 2 TDDDG) & lokale Schriften'
                  : '3. Zero Tracking Cookies, Local Storage (§ 25(2) TDDDG) & Self-Hosted Fonts'}
              </h3>
              <p>
                {isDE
                  ? 'Wir setzen keinerlei Analyse-, Werbe- oder Tracking-Cookies ein. Alle 20 vorinstallierten freien Schriftarten sind lokal im Anwendungspaket eingebettet; es erfolgt kein Abruf von externen Schrift-Servern (wie Google Fonts). Im lokalen Browser-Speicher (localStorage) werden ausschließlich zwei technisch für die von dir gewünschte Darstellung erforderliche Einträge abgelegt (§ 25 Abs. 2 Nr. 2 TDDDG): die gewählte Oberflächensprache (glowstl_lang) sowie der Hinweis, ob das Einführungs-Tutorial bereits geschlossen wurde (glowstl_tour_done_v1).'
                  : 'We do not use analytics, advertising, or tracking cookies. All 20 bundled fonts are self-hosted inside the application bundle without external CDN requests. Only two strictly technical UI keys (glowstl_lang for language and glowstl_tour_done_v1 for tutorial state) are saved locally in localStorage (§ 25(2) No. 2 TDDDG).'}
              </p>

              <h3>
                {isDE
                  ? '4. Statisches Webhosting, cookielose Reichweitenmessung & Drittlandtransfer (Vercel)'
                  : '4. Static Hosting, Cookieless Web Analytics & International Data Transfer (Vercel)'}
              </h3>
              <p>
                {isDE
                  ? `Diese statische Webanwendung wird über ${SITE_CONFIG.legal.hostingProvider} (über europäische CDN-Knoten) ausgeliefert. Beim Aufruf verarbeitet der Hosting-Anbieter kurzzeitig technisch notwendige Verbindungsdaten in Server-Logfiles zur sicheren Bereitstellung (Art. 6 Abs. 1 lit. f DSGVO). Zudem nutzen wir die datenschutzfreundliche, vollständig cookielose Reichweitenmessung „Vercel Web Analytics“ über unsere eigene Domain (/_vercel/insights), um rein aggregierte, anonyme Seitenaufrufzahlen ohne Cookies, ohne Geräte-Fingerprinting und ohne Nutzerprofile zu erfassen (berechtigtes Interesse an der technischen Optimierung gemäß Art. 6 Abs. 1 lit. f DSGVO; kurzlebige Hash-Werte werden innerhalb von 24 Stunden verworfen). Soweit Daten an die Vercel Inc. in den USA übermittelt werden, erfolgt dies auf Grundlage der aktiven Zertifizierung von Vercel unter dem EU-U.S. Data Privacy Framework (Art. 45 DSGVO) sowie EU-Standardvertragsklauseln (Art. 46 DSGVO).`
                  : `This static web application is delivered via ${SITE_CONFIG.legal.hostingProvider} (using European edge CDN nodes). Transient server access logs are processed to ensure reliable delivery and security (Art. 6(1)(f) GDPR). We also use privacy-friendly, strictly cookieless "Vercel Web Analytics" served first-party (/_vercel/insights) to count aggregated, anonymous page views without cookies, device storage, or cross-site user profiles (legitimate interest under Art. 6(1)(f) GDPR; ephemeral hashes are discarded within 24 hours). Any transfer to Vercel Inc. in the USA is safeguarded by Vercel's active certification under the EU-U.S. Data Privacy Framework (Art. 45 GDPR) and EU Standard Contractual Clauses (Art. 46 GDPR).`}
              </p>

              <h3>
                {isDE
                  ? '5. Kontaktaufnahme per E-Mail, externe Links & Betroffenenrechte'
                  : '5. Email Contact, External Links & Your GDPR Rights'}
              </h3>
              <p>
                {isDE
                  ? 'Wenn du uns per E-Mail kontaktierst, werden deine Angaben ausschließlich zur Bearbeitung deiner Anfrage verarbeitet (Art. 6 Abs. 1 lit. b bzw. lit. f DSGVO) und nach Abschluss gelöscht, sofern keine gesetzlichen Aufbewahrungspflichten bestehen. Externe Websites (z. B. PayPal.Me für ein freiwilliges Trinkgeld, GitHub oder das verlinkte Portfolio) werden erst aufgerufen, wenn du den jeweiligen Link aktiv anklickst; ab diesem Zeitpunkt gilt die Datenschutzerklärung des jeweiligen Anbieters. Dir stehen nach der DSGVO jederzeit die Rechte auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung (Art. 18), Datenübertragbarkeit (Art. 20), Widerspruch gegen Verarbeitungen nach Art. 6 Abs. 1 lit. f DSGVO (Art. 21) sowie auf Beschwerde bei einer Datenschutz-Aufsichtsbehörde (Art. 77 DSGVO, z. B. LDI NRW) zu.'
                  : 'If you contact us via email, your message data is used solely to answer your inquiry (Art. 6(1)(b)/(f) GDPR) and deleted afterward unless statutory retention applies. External websites (such as PayPal.Me, GitHub, or portfolio links) receive data only when you actively click them. Under GDPR, you hold the rights of access (Art. 15), rectification (Art. 16), erasure (Art. 17), restriction (Art. 18), portability (Art. 20), objection to Art. 6(1)(f) processing (Art. 21), and complaint before a supervisory authority (Art. 77).'}
              </p>
            </div>
          )}

          {activeTab === 'licenses' && (
            <div className="legal-prose">
              <h3>{isDE ? 'Open-Source-Anwendung (MIT-Lizenz)' : 'Open-Source Software (MIT License)'}</h3>
              <p>
                {isDE
                  ? `Der Programmcode von ${SITE_CONFIG.siteName} steht unter der freien MIT-Lizenz.`
                  : `The ${SITE_CONFIG.siteName} application code is licensed under the MIT License.`}{' '}
                <a
                  href={SITE_CONFIG.githubRepoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-ext-link"
                >
                  GitHub Repository <ExternalLink size={12} />
                </a>
              </p>

              <h3>
                {isDE
                  ? `Schriftarten-Lizenzhinweis (${BUILTIN_FONTS.length} freie Schriften)`
                  : `Font License Notice (${BUILTIN_FONTS.length} Free Fonts)`}
              </h3>
              <p>
                {isDE
                  ? 'Alle 20 integrierten Schriftarten sind lokal eingebunden und stehen unter der SIL Open Font License 1.1 (OFL-1.1) bzw. der Apache License 2.0. Sie dürfen für private und gewerbliche 3D-Druck-Projekte frei verwendet werden (ein Weiterverkauf der reinen Schriftdateien selbst ist gemäß OFL ausgeschlossen). Falls du eigene Schriftdateien (.ttf/.otf/.woff) lädst, beachte bitte die jeweilige Lizenz deiner Schriftdatei.'
                  : 'All 20 built-in fonts are locally bundled under the SIL Open Font License 1.1 (OFL-1.1) or Apache License 2.0, permitting free personal and commercial 3D-printed creations (reselling raw font files by themselves is excluded under OFL). When loading custom font files, please ensure you hold the appropriate font license.'}
              </p>
              <p>
                <a
                  href="/FONT_LICENSES.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-ext-link"
                >
                  {isDE ? 'Vollständige Lizenztexte (lokal)' : 'Full License Texts (local)'}{' '}
                  <ExternalLink size={11} />
                </a>{' '}
                ·{' '}
                <a
                  href="https://openfontlicense.org"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-ext-link"
                >
                  SIL Open Font License 1.1 <ExternalLink size={11} />
                </a>{' '}
                ·{' '}
                <a
                  href="https://www.apache.org/licenses/LICENSE-2.0"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-ext-link"
                >
                  Apache License 2.0 <ExternalLink size={11} />
                </a>
              </p>
              <ul className="license-font-list">
                {BUILTIN_FONTS.map((f) => (
                  <li key={f.id}>
                    <strong>{f.name}</strong> — <span>{f.license}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
