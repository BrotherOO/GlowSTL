import React, { useEffect, useState } from 'react';
import { Coffee, Download, ExternalLink, Heart, Lock, ShieldCheck, X } from 'lucide-react';
import type { Lang } from '../i18n';
import { buildSupportPaymentUrl, SITE_CONFIG } from '../siteConfig';

interface DownloadSupportModalProps {
  isOpen: boolean;
  lang: Lang;
  /** When null, modal opens as a pure voluntary tip/coffee dialog without a file download button */
  fileLabel: string | null;
  requireCountdown: boolean;
  onConfirmDownload: () => void;
  onClose: () => void;
}

export const DownloadSupportModal: React.FC<DownloadSupportModalProps> = ({
  isOpen,
  lang,
  fileLabel,
  requireCountdown,
  onConfirmDownload,
  onClose,
}) => {
  const totalSec = SITE_CONFIG.support.firstDownloadCountdownSec;
  const [selectedPreset, setSelectedPreset] = useState<number | 'custom'>(
    SITE_CONFIG.support.defaultAmountEur
  );
  const [customAmountStr, setCustomAmountStr] = useState<string>('3');
  const isPureSupport = fileLabel === null;
  const effectiveCountdown = requireCountdown && !isPureSupport;
  const [remainingMs, setRemainingMs] = useState<number>(
    effectiveCountdown ? totalSec * 1000 : 0
  );

  useEffect(() => {
    if (!isOpen) return;
    if (!effectiveCountdown) {
      setRemainingMs(0);
      return;
    }

    const totalMs = totalSec * 1000;
    const start = performance.now();
    setRemainingMs(totalMs);

    const timer = window.setInterval(() => {
      const elapsed = performance.now() - start;
      const left = Math.max(0, totalMs - elapsed);
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(timer);
      }
    }, 80);

    return () => window.clearInterval(timer);
  }, [isOpen, effectiveCountdown, totalSec]);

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
  const parsedCustom = Math.max(1, Math.min(500, Number(customAmountStr.replace(',', '.')) || 1));
  const activeAmount = selectedPreset === 'custom' ? parsedCustom : selectedPreset;
  const supportUrl = buildSupportPaymentUrl(activeAmount);
  const isUnlocked = remainingMs <= 0;
  const secondsCeil = Math.max(1, Math.ceil(remainingMs / 1000));
  const progressPct = effectiveCountdown
    ? Math.min(100, Math.max(0, ((totalSec * 1000 - remainingMs) / (totalSec * 1000)) * 100))
    : 100;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card support-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="support-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div className="support-badge-title">
            <span className="support-heart-pill" aria-hidden="true">
              <Heart size={16} />
            </span>
            <h2 id="support-modal-title">
              {isDE
                ? 'Vielen Dank, dass du dieses Tool nutzt!'
                : 'Thank you for using this free tool!'}
            </h2>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label={isDE ? 'Schließen' : 'Close'}
          >
            <X size={18} />
          </button>
        </div>

        <p className="support-lead-text">
          {isDE
            ? 'Ich stelle diesen 3D-Generator komplett kostenlos und Open Source zur Verfügung. Wenn dir das Tool Zeit gespart hat, freue ich mich riesig, wenn du mir freiwillig einen Kaffee / ein kleines Trinkgeld spendierst!'
            : 'I provide this 3D generator completely free and open source. If it saved you manual CAD work, feel free to buy me a coffee / leave a small tip to support the project!'}
        </p>

        {/* Voluntary Tip / Coffee Box (legally phrased as voluntary tip, not tax-deductible donation) */}
        <div className="support-box">
          <span className="field-label">
            {isDE ? 'Freiwilliges Trinkgeld / Kaffeekasse (optional)' : 'Optional tip / Buy me a coffee'}
          </span>

          <div className="support-amount-grid">
            {SITE_CONFIG.support.presetAmountsEur.map((amt) => (
              <button
                key={amt}
                type="button"
                className={`choice-pill support-amt-pill ${
                  selectedPreset === amt ? 'active' : ''
                }`}
                onClick={() => setSelectedPreset(amt)}
              >
                {amt} €
              </button>
            ))}
            <button
              type="button"
              className={`choice-pill support-amt-pill ${
                selectedPreset === 'custom' ? 'active' : ''
              }`}
              onClick={() => setSelectedPreset('custom')}
            >
              {isDE ? 'Eigener Betrag' : 'Custom'}
            </button>
          </div>

          {selectedPreset === 'custom' && (
            <div className="support-custom-row">
              <label htmlFor="custom-tip-input" className="field-label-sm">
                {isDE ? 'Wunschbetrag in Euro:' : 'Custom amount (EUR):'}
              </label>
              <div className="support-custom-input-wrap">
                <input
                  id="custom-tip-input"
                  type="number"
                  min={1}
                  max={500}
                  step={1}
                  value={customAmountStr}
                  onChange={(e) => setCustomAmountStr(e.target.value)}
                />
                <span>€</span>
              </div>
            </div>
          )}

          <a
            href={supportUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="support-pay-btn"
          >
            <Coffee size={16} />
            <span>
              {isDE
                ? `${activeAmount} € für die Kaffeekasse spendieren (PayPal)`
                : `Send €${activeAmount} tip via PayPal`}
            </span>
            <ExternalLink size={14} />
          </a>

          <div className="support-direct-link">
            <span>{isDE ? 'Direktlink:' : 'Direct link:'}</span>{' '}
            <a
              href={SITE_CONFIG.support.paypalMeDirectUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              paypal.me/{SITE_CONFIG.support.paypalMeHandle}
            </a>
          </div>
        </div>

        {/* 3-Second Countdown -> Actual Free STL/ZIP Download Button */}
        {!isPureSupport && (
          <div className="support-download-footer">
            <button
              type="button"
              disabled={!isUnlocked}
              className={`primary-cta-btn countdown-download-btn ${
                !isUnlocked ? 'is-counting' : ''
              }`}
              onClick={() => {
                if (!isUnlocked) return;
                onConfirmDownload();
                onClose();
              }}
            >
              {!isUnlocked && (
                <span
                  className="countdown-progress-bar"
                  style={{ width: `${progressPct}%` }}
                  aria-hidden="true"
                />
              )}
              <span className="countdown-btn-label">
                {isUnlocked ? (
                  <>
                    <Download size={18} />
                    <span>
                      {isDE
                        ? `Jetzt kostenlos herunterladen (${fileLabel})`
                        : `Download for free now (${fileLabel})`}
                    </span>
                  </>
                ) : (
                  <>
                    <Lock size={16} />
                    <span>
                      {isDE
                        ? `Kostenloser Download schaltet frei in ${secondsCeil} s…`
                        : `Free download unlocks in ${secondsCeil} s…`}
                    </span>
                  </>
                )}
              </span>
            </button>

            <div className="support-privacy-note">
              <ShieldCheck size={14} />
              <span>
                {isDE
                  ? '100 % kostenlos & lokal im Browser erstellt — ohne Anmeldung.'
                  : '100% free & generated locally in your browser — no sign-up required.'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
