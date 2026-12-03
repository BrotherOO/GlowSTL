import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from 'lucide-react';
import type { Lang } from '../i18n';

export interface TourStop {
  id: string;
  configStep: 1 | 2 | 3;
  phaseLabelDe: string;
  phaseLabelEn: string;
  selector: string;
  preferredSide: 'left' | 'top' | 'bottom';
  titleDe: string;
  titleEn: string;
  bodyDe: string;
  bodyEn: string;
}

export const TOUR_STOPS: TourStop[] = [
  // === STEP 1: MOTIV (3 Stops) ===
  {
    id: 'motiv-source',
    configStep: 1,
    phaseLabelDe: 'Schritt 1: Motiv',
    phaseLabelEn: 'Step 1: Design',
    selector: '[data-tour="source-tabs"]',
    preferredSide: 'left',
    titleDe: 'Text, Symbol oder eigenes Bild',
    titleEn: 'Text, Symbol, or Custom Image',
    bodyDe:
      'Wähle hier deine Vorlage: ein eigener Name, eines von 20 fertigen Symbolen oder ein eigenes Logo/Bild — alles bleibt zu 100 % lokal in deinem Browser.',
    bodyEn:
      'Choose what to build: a custom name, one of 20 ready-made symbols, or your own logo/image — everything runs 100% locally in your browser.',
  },
  {
    id: 'motiv-font',
    configStep: 1,
    phaseLabelDe: 'Schritt 1: Motiv',
    phaseLabelEn: 'Step 1: Design',
    selector: '[data-tour="name-and-font"]',
    preferredSide: 'left',
    titleDe: 'Wunschname & 20 freie Schriften',
    titleEn: 'Custom Name & 20 Free Fonts',
    bodyDe:
      'Gib hier deinen Namen ein und klicke dich live durch 20 frei nutzbare Schriftarten — oder lade unten deine eigene .ttf/.otf-Schriftdatei.',
    bodyEn:
      'Type any name and preview 20 free built-in fonts in real time — or load your own .ttf/.otf font file below.',
  },
  {
    id: 'motiv-dock',
    configStep: 1,
    phaseLabelDe: 'Schritt 1: Motiv',
    phaseLabelEn: 'Step 1: Design',
    selector: '[data-tour="stage-dock"]',
    preferredSide: 'top',
    titleDe: 'Live-3D-Vorschau & Innenblick',
    titleEn: 'Live 3D Preview & Inside View',
    bodyDe:
      'In der unteren Leiste schaltest du jederzeit zwischen Vorschau, „Innenblick“ (zeigt alle LED-Kanäle offen), Explosion, Druckbett und dem LED-Licht um.',
    bodyEn:
      'Use the bottom dock anytime to switch between Preview, "Inside View" (reveals internal LED channels), Exploded, Print Bed, and LED glow.',
  },

  // === STEP 2: AUFBAU (3 Stops) ===
  {
    id: 'aufbau-mode',
    configStep: 2,
    phaseLabelDe: 'Schritt 2: Aufbau',
    phaseLabelEn: 'Step 2: Structure',
    selector: '[data-tour="construction-mode"]',
    preferredSide: 'left',
    titleDe: 'Steck-Buchstaben vollautomatisch',
    titleEn: 'Automatic Interlocking Letters',
    bodyDe:
      'Als „Steck- & Klebebuchstaben“ erhält jeder Buchstabe automatisch passgenaue Klebetaschen und Positionsnummern — so passen auch große Namen auf jedes Druckbett.',
    bodyEn:
      'In modular letter mode, every character automatically gets precision glue pockets and floor numbers — letting even long names print on standard beds.',
  },
  {
    id: 'aufbau-cable',
    configStep: 2,
    phaseLabelDe: 'Schritt 2: Aufbau',
    phaseLabelEn: 'Step 2: Structure',
    selector: '[data-tour="size-and-cable"]',
    preferredSide: 'left',
    titleDe: 'Größe & LED-Kabeleingang',
    titleEn: 'Height & Power Cable Entry',
    bodyDe:
      'Bestimme die Buchstabenhöhe und lege fest, wo dein LED-Kabel ins Gehäuse führt (Links, Rechts oder Rückwand). Alle Kanäle dazwischen werden automatisch erzeugt.',
    bodyEn:
      'Set your letter height and pick where the LED power cable enters (Left, Right, or Back). Internal connecting channels are cut automatically.',
  },
  {
    id: 'aufbau-mount',
    configStep: 2,
    phaseLabelDe: 'Schritt 2: Aufbau',
    phaseLabelEn: 'Step 2: Structure',
    selector: '[data-tour="mount-and-color"]',
    preferredSide: 'left',
    titleDe: 'Standlinie, Wandhalter & Farbrad',
    titleEn: 'Shelf Stand, Wall Mounts & Colors',
    bodyDe:
      'Richte alle Buchstaben unten standfest aus, füge versenkte Schlüsselloch-Wandaufhängungen auf der Rückseite hinzu und teste deine Wunschfarbe am Farbrad.',
    bodyEn:
      'Align letters flat for shelves, integrate recessed keyhole wall hangers on the back, and preview any filament color with the color wheel.',
  },

  // === STEP 3: EXPORT (3 Stops) ===
  {
    id: 'export-zip',
    configStep: 3,
    phaseLabelDe: 'Schritt 3: Export',
    phaseLabelEn: 'Step 3: Export',
    selector: '[data-tour="export-zip-hero"]',
    preferredSide: 'left',
    titleDe: 'Komplett-Set als .ZIP laden',
    titleEn: 'One-Click Complete .ZIP Set',
    bodyDe:
      'Mit einem Klick lädst du alle Gehäuse und weißen Leucht-Deckel fertig auf (0,0) zentriert in geordneten Ordnern inklusive Montage- und Druckplan herunter.',
    bodyEn:
      'Download all colored housings and white diffuser covers centered at (0,0) in organized folders, complete with an assembly & print guide.',
  },
  {
    id: 'export-parts',
    configStep: 3,
    phaseLabelDe: 'Schritt 3: Export',
    phaseLabelEn: 'Step 3: Export',
    selector: '[data-tour="export-part-list"]',
    preferredSide: 'left',
    titleDe: 'Einzelne Buchstaben prüfen & laden',
    titleEn: 'Inspect & Download Single Letters',
    bodyDe:
      'Hier kannst du jeden Buchstaben über das Augen-Symbol einzeln in 3D hervorheben oder gezielt ein einzelnes Gehäuse bzw. einen Deckel als STL exportieren.',
    bodyEn:
      'Highlight any individual letter in 3D via the eye icon, or export a single letter housing or diffuser cover STL whenever you need a reprint.',
  },
  {
    id: 'export-notes',
    configStep: 3,
    phaseLabelDe: 'Schritt 3: Export',
    phaseLabelEn: 'Step 3: Export',
    selector: '[data-tour="print-notes"]',
    preferredSide: 'left',
    titleDe: 'Stützfrei drucken & fertigstellen',
    titleEn: 'Support-Free Printing & Assembly',
    bodyDe:
      'Alle Teile kommen komplett ohne Stützstruktur aus (0,20 mm Schichthöhe). Hier findest du jederzeit kurze Tipps zum Verkleben und Verkabeln — viel Spaß!',
    bodyEn:
      'Every part prints flat at Z=0 with zero supports needed (0.20 mm layer height). Open these notes anytime for quick gluing & LED wiring tips!',
  },
];

const TOUR_STORAGE_KEY = 'glowstl_tour_done_v1';

export function hasSeenOnboardingTour(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(TOUR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingTourSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, '1');
  } catch {
    // Ignore storage restrictions
  }
}

interface SpotlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface GuidedTourProps {
  isOpen: boolean;
  lang: Lang;
  currentStep: 1 | 2 | 3;
  onSyncConfigStep: (step: 1 | 2 | 3) => void;
  onFinishOrExit: (resetToFirstStep: boolean) => void;
}

export const GuidedTour: React.FC<GuidedTourProps> = ({
  isOpen,
  lang,
  currentStep,
  onSyncConfigStep,
  onFinishOrExit,
}) => {
  const [stopIndex, setStopIndex] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  // Reset to stop 0 whenever tour opens
  useEffect(() => {
    if (isOpen) {
      setStopIndex(0);
    }
  }, [isOpen]);

  const activeStop = TOUR_STOPS[stopIndex] ?? TOUR_STOPS[0];

  // Keep configurator step synced with current tour stop
  useEffect(() => {
    if (!isOpen) return;
    if (currentStep !== activeStop.configStep) {
      onSyncConfigStep(activeStop.configStep);
    }
  }, [isOpen, activeStop.configStep, currentStep, onSyncConfigStep]);

  const measureTarget = useCallback(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setViewport({ w: vw, h: vh });

    const el = document.querySelector(activeStop.selector) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }

    const r = el.getBoundingClientRect();
    const pad = 8;
    setRect({
      x: Math.max(6, r.left - pad),
      y: Math.max(6, r.top - pad),
      w: Math.min(vw - 12, r.width + pad * 2),
      h: Math.min(vh - 12, r.height + pad * 2),
    });
  }, [isOpen, activeStop.selector]);

  // Scroll target smoothly into view & measure after step transitions
  useLayoutEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;

    let raf1 = 0;
    let raf2 = 0;
    const timer = window.setTimeout(() => {
      const el = document.querySelector(activeStop.selector) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      measureTarget();
      window.setTimeout(measureTarget, 220);
    }, 35);

    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(measureTarget);
    });

    const panelScroll = document.querySelector('.panel-scroll');
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    panelScroll?.addEventListener('scroll', measureTarget);

    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
      panelScroll?.removeEventListener('scroll', measureTarget);
    };
  }, [isOpen, stopIndex, currentStep, activeStop.selector, measureTarget]);

  const handleExitEarly = useCallback(() => {
    markOnboardingTourSeen();
    onFinishOrExit(stopIndex >= 3);
  }, [onFinishOrExit, stopIndex]);

  const handleComplete = useCallback(() => {
    markOnboardingTourSeen();
    onFinishOrExit(true);
  }, [onFinishOrExit]);

  const handleNext = useCallback(() => {
    if (stopIndex + 1 < TOUR_STOPS.length) {
      setStopIndex(stopIndex + 1);
    } else {
      handleComplete();
    }
  }, [stopIndex, handleComplete]);

  const handlePrev = useCallback(() => {
    if (stopIndex > 0) {
      setStopIndex(stopIndex - 1);
    }
  }, [stopIndex]);

  // Keyboard navigation (Right/Enter = Next, Left = Prev, Esc = Exit)
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleExitEarly();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, handleExitEarly, handleNext, handlePrev]);

  if (!isOpen) return null;

  const isDE = lang === 'de';
  const isLast = stopIndex === TOUR_STOPS.length - 1;

  // Compute smart popover coordinates so it never overlaps the spotlight target or screen edges
  const cardW = Math.min(356, viewport.w - 28);
  const estCardH = 228;
  let cardLeft = Math.round((viewport.w - cardW) * 0.5);
  let cardTop = Math.round((viewport.h - estCardH) * 0.5);

  if (rect) {
    if (activeStop.preferredSide === 'left' && rect.x > cardW + 28) {
      cardLeft = rect.x - cardW - 18;
      cardTop = Math.min(
        viewport.h - estCardH - 18,
        Math.max(18, rect.y + rect.h * 0.5 - estCardH * 0.5)
      );
    } else if (activeStop.preferredSide === 'top' && rect.y > estCardH + 24) {
      cardLeft = Math.min(
        viewport.w - cardW - 18,
        Math.max(18, rect.x + rect.w * 0.5 - cardW * 0.5)
      );
      cardTop = rect.y - estCardH - 18;
    } else if (rect.y + rect.h + estCardH + 24 < viewport.h) {
      cardLeft = Math.min(
        viewport.w - cardW - 18,
        Math.max(18, rect.x + rect.w * 0.5 - cardW * 0.5)
      );
      cardTop = rect.y + rect.h + 16;
    } else {
      cardLeft = Math.max(16, Math.min(viewport.w - cardW - 16, rect.x - cardW - 16));
      cardTop = Math.max(16, Math.min(viewport.h - estCardH - 16, rect.y));
    }
  }

  return (
    <div className="tour-root" role="dialog" aria-modal="false" aria-label="Kurzanleitung">
      {/* SVG Dimmed Backdrop with Crisp Rounded Cutout around Target */}
      <svg
        className="tour-backdrop-svg"
        width={viewport.w}
        height={viewport.h}
        viewBox={`0 0 ${viewport.w} ${viewport.h}`}
        aria-hidden="true"
      >
        <defs>
          <mask id="tour-spotlight-mask">
            <rect x="0" y="0" width={viewport.w} height={viewport.h} fill="white" />
            {rect && (
              <rect
                x={rect.x}
                y={rect.y}
                width={rect.w}
                height={rect.h}
                rx="14"
                ry="14"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width={viewport.w}
          height={viewport.h}
          fill="rgba(15, 23, 42, 0.56)"
          mask="url(#tour-spotlight-mask)"
        />
        {rect && (
          <rect
            x={rect.x}
            y={rect.y}
            width={rect.w}
            height={rect.h}
            rx="14"
            ry="14"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2"
          />
        )}
      </svg>

      {/* Floating Guided Coachmark Card */}
      <div
        className="tour-card"
        style={{
          width: `${cardW}px`,
          left: `${cardLeft}px`,
          top: `${cardTop}px`,
        }}
      >
        <div className="tour-card-top">
          <div className="tour-phase-pill">
            <Sparkles size={12} />
            <span>{isDE ? activeStop.phaseLabelDe : activeStop.phaseLabelEn}</span>
            <span className="tour-step-counter">
              {stopIndex + 1} / {TOUR_STOPS.length}
            </span>
          </div>

          <button
            type="button"
            className="tour-close-x"
            onClick={handleExitEarly}
            title={isDE ? 'Tutorial beenden' : 'Exit tutorial'}
            aria-label={isDE ? 'Tutorial beenden' : 'Exit tutorial'}
          >
            <X size={15} />
          </button>
        </div>

        {/* 9-Dot Progress Indicator (grouped visually in 3s) */}
        <div className="tour-dots" aria-hidden="true">
          {TOUR_STOPS.map((st, idx) => (
            <button
              key={st.id}
              type="button"
              className={`tour-dot ${idx === stopIndex ? 'active' : ''} ${
                idx < stopIndex ? 'done' : ''
              } ${idx === 2 || idx === 5 ? 'group-gap' : ''}`}
              onClick={() => setStopIndex(idx)}
              tabIndex={-1}
            />
          ))}
        </div>

        <h3 className="tour-title">{isDE ? activeStop.titleDe : activeStop.titleEn}</h3>
        <p className="tour-body">{isDE ? activeStop.bodyDe : activeStop.bodyEn}</p>

        <div className="tour-actions">
          <button type="button" className="tour-skip-btn" onClick={handleExitEarly}>
            {isDE ? 'Tutorial beenden' : 'Exit tutorial'}
          </button>

          <div className="tour-nav-btns">
            {stopIndex > 0 && (
              <button
                type="button"
                className="tour-prev-btn"
                onClick={handlePrev}
                aria-label={isDE ? 'Zurück' : 'Back'}
              >
                <ArrowLeft size={14} />
              </button>
            )}

            <button type="button" className="tour-next-btn" onClick={handleNext}>
              {isLast ? (
                <>
                  <Check size={15} />
                  <span>{isDE ? 'Fertig & Loslegen' : 'Start Creating'}</span>
                </>
              ) : (
                <>
                  <span>{isDE ? 'Weiter' : 'Next'}</span>
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
