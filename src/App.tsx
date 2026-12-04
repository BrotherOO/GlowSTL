import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import JSZip from 'jszip';
import type { Font } from 'opentype.js';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Coffee,
  Download,
  ExternalLink,
  Eye,
  Focus,
  Globe,
  Image as ImageIcon,
  Info,
  Lightbulb,
  LockOpen,
  Package,
  RotateCcw,
  Shapes,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Type,
  Upload,
} from 'lucide-react';
import { BrandLogo } from './components/BrandLogo';
import { ColorWheelPicker } from './components/ColorWheelPicker';
import { DownloadSupportModal } from './components/DownloadSupportModal';
import { GuidedTour, hasSeenOnboardingTour } from './components/GuidedTour';
import { LegalModal, type LegalTab } from './components/LegalModal';
import { Preview2D } from './components/Preview2D';
import { Preview3D } from './components/Preview3D';
import { computeSignSlabs, normalizeInputContours } from './geometry/clipperOps';
import { buildMeshFromSlabs, exportBinarySTL } from './geometry/mesher';
import { buildModularTextSign } from './geometry/modularSign';
import { detectInitialLang, getSafetyErrorMessage, persistLang, syncDocumentLang, type Lang } from './i18n';
import {
  checkRegionsSafety,
  checkTextSafety,
  MAX_TEXT_LENGTH,
  validateFontFile,
  validateImageFile,
  validateSvgSecurity,
} from './security/contentGuard';
import { buildSupportPaymentUrl, SITE_CONFIG } from './siteConfig';
import {
  DEFAULT_IMAGE_TRACE_CONFIG,
  DEFAULT_MODULAR_CONFIG,
  DEFAULT_SIGN_PARAMS,
  type BridgeMode,
  type CableEntryMode,
  type CameraFocusRequest,
  type GeneratedSignResult,
  type ImageFillMode,
  type ImageTraceConfig,
  type InputMode,
  type JoinStyle,
  type ModularConfig,
  type ModularLetterPart,
  type Point2D,
  type SignParams,
  type ViewMode,
} from './types';
import {
  BUILTIN_FONTS,
  FONT_CATEGORIES,
  loadBuiltinFont,
  parseFontBuffer,
  textToContours,
  type FontCategory,
} from './vectorize/fontVector';
import {
  extractImageScalarField,
  loadImageElement,
  traceFieldToContours,
} from './vectorize/imageVector';
import { SVG_PRESETS } from './vectorize/presets';
import { svgToContours } from './vectorize/svgVector';

type ConfigStep = 1 | 2 | 3;

type FocusIntentKind =
  | 'cableEntry'
  | 'wallMounts'
  | 'alignBottom'
  | 'channels'
  | 'numbering'
  | 'ledgeFit'
  | 'wallCorner'
  | 'part'
  | 'overview';

const INITIAL_MODULAR_LAMP_PARAMS: SignParams = {
  ...DEFAULT_SIGN_PARAMS,
  targetHeightMm: 120,
  outerWallMm: 5.5,
  holeWallMm: 1.2,
  shelfWidthMm: 1.2,
  totalHeightMm: 42.0,
  baseThicknessMm: 1.0,
  ledgeHeightMm: 26.0,
  coverPlateMm: 0.4,
  toleranceMm: 0.28,
  joinType: 'round',
  coverPrintFlat: true,
  bridgeMode: 'none',
  bridgeBarHeightMm: 8.0,
  ledHoleEnabled: false,
  ledHoleDiameterMm: 6.0,
};

const BODY_SWATCHES = [
  { color: '#1e293b', label: 'Anthrazit', labelEn: 'Charcoal' },
  { color: '#2563eb', label: 'Kobaltblau', labelEn: 'Cobalt Blue' },
  { color: '#0f766e', label: 'Petrol', labelEn: 'Teal' },
  { color: '#e11d48', label: 'Himbeerrot', labelEn: 'Crimson' },
  { color: '#d97706', label: 'Bernstein', labelEn: 'Amber' },
  { color: '#7c3aed', label: 'Violett', labelEn: 'Violet' },
];

function useSystemDarkMode(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setIsDark(e.matches);
    setIsDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDark;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[ä]/g, 'ae')
      .replace(/[ö]/g, 'oe')
      .replace(/[ü]/g, 'ue')
      .replace(/[ß]/g, 'ss')
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'led_lampe'
  );
}

export default function App() {
  const isDark = useSystemDarkMode();
  const [lang, setLang] = useState<Lang>(detectInitialLang);
  const isDE = lang === 'de';

  useEffect(() => {
    syncDocumentLang(lang);
  }, [lang]);

  const handleToggleLang = useCallback(() => {
    const next: Lang = lang === 'de' ? 'en' : 'de';
    setLang(next);
    persistLang(next);
  }, [lang]);

  // Auto-launch the 9-step guided tutorial once for first-time visitors
  useEffect(() => {
    if (!hasSeenOnboardingTour()) {
      const timer = window.setTimeout(() => {
        setIsTourOpen(true);
      }, 420);
      return () => window.clearTimeout(timer);
    }
  }, []);

  const startGuidedTour = useCallback(() => {
    setInputMode('text');
    setModularConfig((prev) => ({ ...prev, enabled: true }));
    setShowPartList(true);
    setStep(1);
    setIsTourOpen(true);
  }, []);

  // Guided configurator step (1 = Motiv, 2 = Aufbau, 3 = Export)
  const [step, setStep] = useState<ConfigStep>(1);
  const [inputMode, setInputMode] = useState<InputMode>('text');

  // Text / Font state — starts with "NAME" in "Titan One"
  const [textValue, setTextValue] = useState('NAME');
  const [letterSpacingMm, setLetterSpacingMm] = useState(2);
  const [selectedFontId, setSelectedFontId] = useState<string>('titan-one');
  const [fontCategory, setFontCategory] = useState<FontCategory>('all');
  const [customFontName, setCustomFontName] = useState<string | null>(null);
  const [activeFont, setActiveFont] = useState<Font | null>(null);
  const [fontLoading, setFontLoading] = useState(false);
  const [showSpacingControl, setShowSpacingControl] = useState(false);

  // Modular Name Lamp automation config
  const [modularConfig, setModularConfig] = useState<ModularConfig>(DEFAULT_MODULAR_CONFIG);

  // SVG state
  const [activePresetId, setActivePresetId] = useState<string | null>(SVG_PRESETS[0].id);
  const [svgContent, setSvgContent] = useState<string>(SVG_PRESETS[0].svg);
  const [svgName, setSvgName] = useState<string>(SVG_PRESETS[0].name);
  const [svgCurveSegments, setSvgCurveSegments] = useState(24);
  const [svgFillRule, setSvgFillRule] = useState<'evenodd' | 'nonzero'>('evenodd');
  const [showSvgAdvanced, setShowSvgAdvanced] = useState(false);

  // Image state
  const [imageField, setImageField] = useState<{
    width: number;
    height: number;
    field: Float32Array;
    previewDataUrl: string;
    name: string;
  } | null>(null);
  const [imageElement, setImageElement] = useState<HTMLImageElement | null>(null);
  const [imageFileName, setImageFileName] = useState<string>('bild');
  const [imageConfig, setImageConfig] = useState<ImageTraceConfig>(DEFAULT_IMAGE_TRACE_CONFIG);
  const [showImageAdvanced, setShowImageAdvanced] = useState(false);

  // Geometry & progressive disclosure state
  const [params, setParams] = useState<SignParams>(INITIAL_MODULAR_LAMP_PARAMS);
  const [showAdvancedParams, setShowAdvancedParams] = useState(false);
  const [showPartList, setShowPartList] = useState(true);
  const [showPrintNotes, setShowPrintNotes] = useState(false);

  // Viewport & modal state
  const [viewMode, setViewMode] = useState<ViewMode>('assembled');
  const [stageTab, setStageTab] = useState<'3d' | '2d'>('3d');
  const [focusedPartIndex, setFocusedPartIndex] = useState<number | null>(null);
  const [bodyColor, setBodyColor] = useState('#1e293b');
  const [coverColor, setCoverColor] = useState('#ffffff');
  const [ledGlow, setLedGlow] = useState(true);
  const [reframeKey, setReframeKey] = useState(0);
  const [cameraRequest, setCameraRequest] = useState<CameraFocusRequest | null>(null);
  const [isSpotLocked, setIsSpotLocked] = useState(false);
  const [manualMoveWhileLocked, setManualMoveWhileLocked] = useState(false);
  const [pendingFocus, setPendingFocus] = useState<{
    seq: number;
    kind: FocusIntentKind;
    partIndex?: number;
  } | null>(null);
  const focusSeqRef = useRef(0);
  const lastProcessedFocusSeqRef = useRef(0);
  const seenFocusKeysRef = useRef<Set<string>>(new Set());
  const [legalModalTab, setLegalModalTab] = useState<LegalTab | null>(null);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [hasCompletedFirstCountdown, setHasCompletedFirstCountdown] = useState(false);
  const [pendingDownload, setPendingDownload] = useState<{
    fileLabel: string | null;
    execute: () => void;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);

  // Support template deep-links from /vorlagen/ & SEO guide (?mode=svg&preset=heart, ?mode=image, ?font=bungee)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const qMode = sp.get('mode');
    const qPreset = sp.get('preset');
    const qFont = sp.get('font');
    const qLegal = sp.get('legal');

    if (qMode === 'svg' || qMode === 'image' || qMode === 'text') {
      setInputMode(qMode);
    }
    if (qPreset) {
      const foundPreset = SVG_PRESETS.find((p) => p.id === qPreset);
      if (foundPreset) {
        setInputMode('svg');
        setActivePresetId(foundPreset.id);
        setSvgContent(foundPreset.svg);
        setSvgName(foundPreset.name);
      }
    }
    if (qFont && BUILTIN_FONTS.some((f) => f.id === qFont)) {
      setSelectedFontId(qFont);
    }
    if (qLegal === 'impressum' || qLegal === 'privacy' || qLegal === 'licenses') {
      setLegalModalTab(qLegal);
    }
  }, []);

  const handleNativeShare = useCallback(async () => {
    const shareUrl = SITE_CONFIG.siteUrl;
    const shareTitle =
      lang === 'de'
        ? 'GlowSTL — Kostenloser 3D-Druck Leuchtschild & Namenslampen Generator'
        : 'GlowSTL — Free 3D Printable LED Name Lamp & Sign STL Generator';
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: shareTitle, url: shareUrl });
        return;
      } catch {
        // User cancelled or share failed — fall back to clipboard
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedShareLink(true);
        window.setTimeout(() => setCopiedShareLink(false), 2200);
      } catch {
        // Ignore clipboard errors
      }
    }
  }, [lang]);

  const fontInputRef = useRef<HTMLInputElement>(null);
  const svgInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);

  // Reset part focus if text changes
  useEffect(() => {
    setFocusedPartIndex(null);
  }, [textValue, inputMode, modularConfig.enabled]);

  // Migrate any legacy HMR bridgeMode ('baseBar') to 'none' and keep active SVG preset synced
  useEffect(() => {
    if (params.bridgeMode !== 'none' && params.bridgeMode !== 'silhouettePlate') {
      setParams((prev) => ({ ...prev, bridgeMode: 'none' }));
    }
  }, [params.bridgeMode]);

  useEffect(() => {
    const preset =
      (activePresetId ? SVG_PRESETS.find((p) => p.id === activePresetId) : undefined) ??
      (svgContent.includes('M100 130 C100 130 150 92') ? SVG_PRESETS[0] : undefined);
    if (preset && preset.svg !== svgContent) {
      setSvgContent(preset.svg);
      setSvgName(preset.name);
    }
  }, [activePresetId, svgContent]);

  // Load selected built-in font
  useEffect(() => {
    if (selectedFontId === 'custom') return;
    const info = BUILTIN_FONTS.find((f) => f.id === selectedFontId);
    if (!info) return;
    let cancelled = false;
    setFontLoading(true);
    loadBuiltinFont(info.url)
      .then((f) => {
        if (!cancelled) {
          setActiveFont(f);
          setErrorMsg(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : 'Schriftfehler');
      })
      .finally(() => {
        if (!cancelled) setFontLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFontId]);

  // Re-extract scalar field when image or blurRadius changes
  useEffect(() => {
    if (!imageElement) return;
    try {
      const res = extractImageScalarField(imageElement, imageConfig.blurRadius);
      setImageField({ ...res, name: imageFileName });
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bildfehler');
    }
  }, [imageElement, imageConfig.blurRadius, imageFileName]);

  const handleFontUpload = useCallback(
    async (file: File) => {
      try {
        const safety = await validateFontFile(file);
        if (!safety.allowed) {
          setErrorMsg(getSafetyErrorMessage(safety.reasonCode, lang));
          return;
        }
        const buf = await file.arrayBuffer();
        const font = parseFontBuffer(buf);
        setActiveFont(font);
        setCustomFontName(file.name);
        setSelectedFontId('custom');
        setInputMode('text');
        setStep(1);
        setErrorMsg(null);
      } catch {
        setErrorMsg(
          lang === 'de'
            ? 'Schriftdatei konnte nicht gelesen werden (.ttf, .otf oder .woff verwenden).'
            : 'Font file could not be parsed (please use .ttf, .otf, or .woff).'
        );
      }
    },
    [lang]
  );

  const handleSvgFile = useCallback(
    async (file: File) => {
      try {
        if (file.size > 2 * 1024 * 1024) {
          setErrorMsg(getSafetyErrorMessage('file_too_large', lang));
          return;
        }
        const text = await file.text();
        const safety = validateSvgSecurity(text, file.name);
        if (!safety.allowed) {
          setErrorMsg(getSafetyErrorMessage(safety.reasonCode, lang));
          return;
        }
        setActivePresetId(null);
        setSvgContent(text);
        setSvgName(file.name.replace(/\.svg$/i, ''));
        setInputMode('svg');
        setStep(1);
        setReframeKey((k) => k + 1);
        setErrorMsg(null);
      } catch {
        setErrorMsg(
          lang === 'de' ? 'SVG-Datei konnte nicht gelesen werden.' : 'SVG file could not be read.'
        );
      }
    },
    [lang]
  );

  const handleImageFile = useCallback(
    async (file: File) => {
      const safety = await validateImageFile(file);
      if (!safety.allowed) {
        setErrorMsg(getSafetyErrorMessage(safety.reasonCode, lang));
        return;
      }
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(url);
        setImageElement(img);
        setImageFileName(file.name.replace(/\.[^.]+$/, ''));
        setInputMode('image');
        setStep(1);
        setReframeKey((k) => k + 1);
        setErrorMsg(null);
      } catch {
        setErrorMsg(
          lang === 'de' ? 'Bild konnte nicht geladen werden.' : 'Image could not be loaded.'
        );
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    [lang]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDraggingOver(false);
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.ttf') || lower.endsWith('.otf') || lower.endsWith('.woff')) {
        handleFontUpload(file);
      } else if (lower.endsWith('.svg') || file.type === 'image/svg+xml') {
        handleSvgFile(file);
      } else if (file.type.startsWith('image/')) {
        handleImageFile(file);
      }
    },
    [handleFontUpload, handleImageFile, handleSvgFile]
  );

  const isModularActive = inputMode === 'text' && modularConfig.enabled;

  // Defer heavy geometry calculation for smooth 60fps interaction
  const deferredCalcState = useDeferredValue({
    inputMode,
    activeFont,
    textValue,
    letterSpacingMm,
    modularConfig,
    activePresetId,
    svgContent,
    svgCurveSegments,
    svgFillRule,
    imageField,
    imageConfig,
    params,
    lang,
  });

  const isComputing =
    deferredCalcState.textValue !== textValue ||
    deferredCalcState.letterSpacingMm !== letterSpacingMm ||
    deferredCalcState.modularConfig !== modularConfig ||
    deferredCalcState.params !== params ||
    deferredCalcState.imageConfig !== imageConfig ||
    deferredCalcState.svgCurveSegments !== svgCurveSegments;

  // Build 3D result (either Modular Per-Letter Engine or Single-Piece Engine)
  const { signResult, vectorError } = useMemo<{
    signResult: GeneratedSignResult | null;
    vectorError: string | null;
  }>(() => {
    const s = deferredCalcState;
    try {
      if (s.inputMode === 'text') {
        const textCheck = checkTextSafety(s.textValue);
        if (!textCheck.allowed) {
          return {
            signResult: null,
            vectorError: getSafetyErrorMessage(textCheck.reasonCode, s.lang),
          };
        }
      }

      if (s.inputMode === 'text' && s.modularConfig.enabled) {
        if (!s.activeFont || !s.textValue.trim()) {
          return { signResult: null, vectorError: null };
        }
        const res = buildModularTextSign(s.activeFont, s.textValue, s.params, s.modularConfig);
        return { signResult: res, vectorError: null };
      }

      let contours: Point2D[][] = [];
      let fillRule: 'evenodd' | 'nonzero' = 'nonzero';

      if (s.inputMode === 'text') {
        if (!s.activeFont) return { signResult: null, vectorError: null };
        contours = textToContours(s.activeFont, {
          text: s.textValue,
          letterSpacingMm: s.letterSpacingMm,
          lineHeightMultiplier: 1.15,
        });
        fillRule = 'nonzero';
      } else if (s.inputMode === 'svg') {
        if (!s.svgContent.trim()) return { signResult: null, vectorError: null };
        contours = svgToContours(s.svgContent, s.svgCurveSegments);
        fillRule = s.svgFillRule;
      } else if (s.inputMode === 'image') {
        if (!s.imageField) return { signResult: null, vectorError: null };
        contours = traceFieldToContours(
          s.imageField.width,
          s.imageField.height,
          s.imageField.field,
          s.imageConfig
        );
        fillRule = 'evenodd';
      }

      if (contours.length === 0) return { signResult: null, vectorError: null };

      const regions = normalizeInputContours(contours, s.params.targetHeightMm, fillRule);
      if (
        (s.inputMode === 'svg' && s.activePresetId === null) ||
        s.inputMode === 'image'
      ) {
        const regionCheck = checkRegionsSafety(regions);
        if (!regionCheck.allowed) {
          return {
            signResult: null,
            vectorError: getSafetyErrorMessage(regionCheck.reasonCode, s.lang),
          };
        }
      }

      const slabs = computeSignSlabs(
        regions,
        s.params,
        s.inputMode === 'image'
          ? { fillMode: s.imageConfig.fillMode, inkBoldMm: s.imageConfig.inkBoldMm }
          : { fillMode: 'cutout' }
      );
      const bodyMesh = buildMeshFromSlabs(slabs.bodySlabs);
      const coverMesh = buildMeshFromSlabs(slabs.coverSlabs);
      return {
        signResult: {
          bodyMesh,
          coverMesh,
          debug: slabs.debug,
          warnings: slabs.warnings,
        },
        vectorError: null,
      };
    } catch (err) {
      return {
        signResult: null,
        vectorError: err instanceof Error ? err.message : 'Fehler bei der 3D-Berechnung',
      };
    }
  }, [deferredCalcState]);

  const exportBaseName = useMemo(() => {
    if (inputMode === 'text') return sanitizeFilename(textValue || 'name');
    if (inputMode === 'svg') return sanitizeFilename(svgName || 'symbol');
    return sanitizeFilename(imageFileName || 'motiv');
  }, [inputMode, textValue, svgName, imageFileName]);

  const modularParts = signResult?.modularParts;

  const triggerDirectFocus = useCallback((kind: FocusIntentKind, partIndex?: number) => {
    focusSeqRef.current += 1;
    setStageTab('3d');
    setPendingFocus({ seq: focusSeqRef.current, kind, partIndex });
  }, []);

  // Trigger camera zoom at most ONCE per setting across the session so repeated edits never yank the camera
  const triggerFocusOnce = useCallback(
    (onceKey: string, kind: FocusIntentKind, onFirstTrigger?: () => void) => {
      if (seenFocusKeysRef.current.has(onceKey)) {
        return;
      }
      seenFocusKeysRef.current.add(onceKey);
      if (onFirstTrigger) {
        onFirstTrigger();
      }
      focusSeqRef.current += 1;
      setStageTab('3d');
      setPendingFocus({ seq: focusSeqRef.current, kind });
    },
    []
  );

  const releaseSpotLock = useCallback(() => {
    setIsSpotLocked(false);
    setManualMoveWhileLocked(false);
    setFocusedPartIndex(null);
    setPendingFocus(null);
    setReframeKey((k) => k + 1);
  }, []);

  const handleUserCameraInteract = useCallback(
    (isTargetOffCenter: boolean) => {
      if (isSpotLocked || isTargetOffCenter) {
        setIsSpotLocked(true);
        setManualMoveWhileLocked(true);
      }
    },
    [isSpotLocked]
  );

  // Resolve pending camera focus intent as soon as up-to-date geometry landmarks are ready
  useEffect(() => {
    if (!pendingFocus || isComputing || !signResult) return;
    if (lastProcessedFocusSeqRef.current === pendingFocus.seq) return;
    lastProcessedFocusSeqRef.current = pendingFocus.seq;

    const { seq, kind, partIndex } = pendingFocus;
    const lm = signResult.debug.landmarks;
    const b = signResult.bodyMesh.bounds;
    const w = Math.max(80, b.maxX - b.minX);
    const h = Math.max(60, b.maxY - b.minY);
    const totalZ = Math.max(20, params.totalHeightMm);

    const overviewFallback = () => {
      const span = Math.max(w * 0.95, h * 0.95, 175);
      setIsSpotLocked(false);
      setManualMoveWhileLocked(false);
      setCameraRequest({
        id: seq,
        target: [0, 0, totalZ * 0.32],
        worldOffset: [0, span * 0.72 - totalZ * 0.32, span * 1.12],
      });
    };

    const activateSpotFocus = (req: CameraFocusRequest) => {
      setIsSpotLocked(true);
      setManualMoveWhileLocked(false);
      setCameraRequest(req);
    };

    if (kind === 'overview') {
      overviewFallback();
      return;
    }

    if (kind === 'cableEntry') {
      const entry = lm?.cableEntry;
      if (!entry) {
        overviewFallback();
        return;
      }
      if (entry.side === 'left') {
        activateSpotFocus({
          id: seq,
          target: [entry.x, entry.y, entry.z],
          worldOffset: [-118, 56, 74],
          highlightPoints: [[entry.x, entry.y, entry.z]],
        });
      } else if (entry.side === 'right') {
        activateSpotFocus({
          id: seq,
          target: [entry.x, entry.y, entry.z],
          worldOffset: [118, 56, 74],
          highlightPoints: [[entry.x, entry.y, entry.z]],
        });
      } else if (entry.side === 'back') {
        activateSpotFocus({
          id: seq,
          target: [entry.x, entry.y, 0],
          worldOffset: [-24, -142, 58],
          highlightPoints: [[entry.x, entry.y, 0]],
        });
      }
      return;
    }

    if (kind === 'wallMounts') {
      const mounts = lm?.wallMounts;
      if (!mounts || mounts.length === 0) {
        overviewFallback();
        return;
      }
      const midX = (mounts[0].x + mounts[mounts.length - 1].x) * 0.5;
      const sharedY = mounts[0].y;
      activateSpotFocus({
        id: seq,
        target: [midX, sharedY, 0],
        worldOffset: [0, -Math.max(210, w * 0.78), 46],
        highlightPoints: mounts.map((m) => [m.x, m.y, 0]),
      });
      return;
    }

    if (kind === 'alignBottom') {
      const minY = lm?.bottomLineY ?? b.minY;
      activateSpotFocus({
        id: seq,
        target: [0, minY + 14, totalZ * 0.32],
        worldOffset: [0, 32, Math.max(205, w * 0.76)],
      });
      return;
    }

    if (kind === 'channels') {
      const ch = lm?.firstChannel;
      if (ch) {
        activateSpotFocus({
          id: seq,
          target: [ch.x, ch.y, ch.z],
          worldOffset: [18, 126, 54],
          highlightPoints: [[ch.x, ch.y, ch.z]],
        });
      } else {
        overviewFallback();
      }
      return;
    }

    if (kind === 'numbering') {
      const fn = lm?.firstNumber;
      if (fn) {
        activateSpotFocus({
          id: seq,
          target: [fn.x, fn.y, fn.z],
          worldOffset: [0, 112, 34],
          highlightPoints: [[fn.x, fn.y, fn.z]],
        });
      } else {
        overviewFallback();
      }
      return;
    }

    if (kind === 'ledgeFit') {
      const p0 = signResult.modularParts?.[0]?.bodyMeshWorld.bounds ?? b;
      const cx = (p0.minX + p0.maxX) * 0.5;
      const cy = (p0.minY + p0.maxY) * 0.5;
      activateSpotFocus({
        id: seq,
        target: [cx, cy, params.ledgeHeightMm],
        worldOffset: [-52, 96, 94],
      });
      return;
    }

    if (kind === 'wallCorner') {
      const p0 = signResult.modularParts?.[0]?.bodyMeshWorld.bounds ?? b;
      activateSpotFocus({
        id: seq,
        target: [p0.minX + 22, p0.minY + 24, totalZ * 0.5],
        worldOffset: [-92, 92, 108],
      });
      return;
    }

    if (kind === 'part' && partIndex !== undefined && signResult.modularParts) {
      const part = signResult.modularParts.find((p) => p.index === partIndex);
      if (part) {
        const pb = part.bodyMeshWorld.bounds;
        const cx = (pb.minX + pb.maxX) * 0.5;
        const cy = (pb.minY + pb.maxY) * 0.5;
        activateSpotFocus({
          id: seq,
          target: [cx, cy, totalZ * 0.38],
          worldOffset: [20, 132, 142],
        });
        return;
      }
    }

    overviewFallback();
  }, [pendingFocus, isComputing, signResult, params.totalHeightMm, params.ledgeHeightMm]);

  // Open support + 3s countdown modal before executing any STL/ZIP download
  const requestDownload = useCallback((fileLabel: string, execute: () => void) => {
    setPendingDownload({ fileLabel, execute });
  }, []);

  // Single-piece downloads
  const executeDownloadBody = () => {
    if (!signResult || signResult.bodyMesh.triangleCount === 0) return;
    const stl = exportBinarySTL(signResult.bodyMesh, `${exportBaseName}_gehaeuse`);
    downloadBlob(
      new Blob([stl], { type: 'application/octet-stream' }),
      `${exportBaseName}_gehaeuse.stl`
    );
  };

  const handleDownloadBody = () => {
    if (!signResult || signResult.bodyMesh.triangleCount === 0) return;
    requestDownload(`${exportBaseName}_gehaeuse.stl`, executeDownloadBody);
  };

  const executeDownloadCover = () => {
    if (!signResult || signResult.coverMesh.triangleCount === 0) return;
    const stl = exportBinarySTL(signResult.coverMesh, `${exportBaseName}_deckel`);
    downloadBlob(
      new Blob([stl], { type: 'application/octet-stream' }),
      `${exportBaseName}_leucht_deckel.stl`
    );
  };

  const handleDownloadCover = () => {
    if (!signResult || signResult.coverMesh.triangleCount === 0) return;
    requestDownload(`${exportBaseName}_leucht_deckel.stl`, executeDownloadCover);
  };

  // Modular single-part downloads
  const handleDownloadPartBody = (part: ModularLetterPart) => {
    const fname = `${exportBaseName}_${part.fileSlug}_gehaeuse.stl`;
    requestDownload(fname, () => {
      const stl = exportBinarySTL(
        part.bodyMeshCentered,
        `${exportBaseName}_${part.fileSlug}_body`
      );
      downloadBlob(new Blob([stl], { type: 'application/octet-stream' }), fname);
    });
  };

  const handleDownloadPartCover = (part: ModularLetterPart) => {
    const fname = `${exportBaseName}_${part.fileSlug}_deckel.stl`;
    requestDownload(fname, () => {
      const stl = exportBinarySTL(
        part.coverMeshCentered,
        `${exportBaseName}_${part.fileSlug}_cover`
      );
      downloadBlob(new Blob([stl], { type: 'application/octet-stream' }), fname);
    });
  };

  // Modular batch ZIP downloads (All Complete / Only Bodies / Only Covers) + Easy README_ANLEITUNG.txt
  const executeDownloadBatchZip = async (scope: 'all' | 'bodies' | 'covers') => {
    if (!signResult) return;
    const zip = new JSZip();
    const activeBuiltin = BUILTIN_FONTS.find((f) => f.id === selectedFontId);
    const fontInfoLine =
      inputMode === 'text'
        ? selectedFontId === 'custom' && customFontName
          ? `Verwendete Schriftart: Eigene Schriftdatei (${customFontName}) — bitte eigene Schriftlizenz beachten.`
          : `Verwendete Schriftart: ${activeBuiltin?.name ?? 'Standard'} (${activeBuiltin?.license ?? 'SIL OFL 1.1 / Apache 2.0'}) — frei für private & gewerbliche 3D-Drucke.`
        : `Verwendetes Motiv: ${inputMode === 'svg' ? `Symbol / Vektorgrafik (${svgName})` : `Bild-Import (${imageFileName})`}`;
    const tipUrl = buildSupportPaymentUrl(SITE_CONFIG.support.defaultAmountEur);

    if (modularParts && modularParts.length > 0) {
      const bodyFolder = scope === 'all' ? zip.folder('1_gehaeuse_farbig')! : zip;
      const coverFolder = scope === 'all' ? zip.folder('2_leucht_deckel_weiss')! : zip;

      for (const part of modularParts) {
        if ((scope === 'all' || scope === 'bodies') && part.bodyMeshCentered.triangleCount > 0) {
          bodyFolder.file(
            `${exportBaseName}_${part.fileSlug}_gehaeuse.stl`,
            exportBinarySTL(part.bodyMeshCentered, `${exportBaseName}_${part.fileSlug}_body`)
          );
        }
        if ((scope === 'all' || scope === 'covers') && part.coverMeshCentered.triangleCount > 0) {
          coverFolder.file(
            `${exportBaseName}_${part.fileSlug}_deckel.stl`,
            exportBinarySTL(part.coverMeshCentered, `${exportBaseName}_${part.fileSlug}_cover`)
          );
        }
      }

      const totalW = (
        signResult.bodyMesh.bounds.maxX - signResult.bodyMesh.bounds.minX
      ).toFixed(0);
      const totalH = (
        signResult.bodyMesh.bounds.maxY - signResult.bodyMesh.bounds.minY
      ).toFixed(0);
      const totalZ = (
        signResult.bodyMesh.bounds.maxZ - signResult.bodyMesh.bounds.minZ
      ).toFixed(0);

      const orderLines = modularParts.map((p) => {
        const extras: string[] = [];
        if (p.hasCableEntry) extras.push('Kabeleingang');
        if (p.hasWallMount) extras.push('Wandaufhängung');
        return `  ${p.displayLabel.padEnd(12)} -> ${p.partBoundsMm.w.toFixed(0)} x ${p.partBoundsMm.h.toFixed(0)} mm ${extras.length ? `(${extras.join(', ')})` : ''}`;
      });

      const mountPts = signResult.debug.landmarks?.wallMounts ?? [];
      const mountSpacingLine =
        mountPts.length >= 2
          ? `  • Waagerechter Bohrabstand für Wandmontage (exakt auf einer Höhe): ${Math.abs(mountPts[mountPts.length - 1].x - mountPts[0].x).toFixed(1)} mm`
          : null;

      const readmeTxt = [
        `====================================================================`,
        `  VIELEN DANK FÜR DIE NUTZUNG VON ${SITE_CONFIG.siteName.toUpperCase()}!`,
        `====================================================================`,
        `Dein Projekt: ${textValue.trim()}`,
        `Fertige Gesamtgröße: ca. ${totalW} x ${totalH} x ${totalZ} mm (${modularParts.length} Buchstaben-Module)`,
        ``,
        `KLEINES DANKESCHÖN / KAFFEEKASSE (FREIWILLIG):`,
        `Ich stelle dir dieses Open-Source-Tool komplett kostenlos zur Verfügung.`,
        `Wenn dir der Generator Zeit und Arbeit gespart hat, freue ich mich riesig,`,
        `wenn du mir freiwillig einen Kaffee / ein kleines Trinkgeld spendierst:`,
        `-> PayPal.Me (freier Betrag): ${SITE_CONFIG.support.paypalMeDirectUrl}`,
        `-> Schneller ${SITE_CONFIG.support.defaultAmountEur}-€-Kaffee: ${tipUrl}`,
        `-> Projekt-Website: ${SITE_CONFIG.siteUrl}`,
        ``,
        `--------------------------------------------------------------------`,
        `  GANZ EINFACHE SCHRITT-FÜR-SCHRITT-ANLEITUNG`,
        `--------------------------------------------------------------------`,
        `Alle STL-Dateien liegen schon flach und mittig auf dem Druckbett (Z = 0).`,
        `Du brauchst KEINE Stützstruktur (Support = Aus)!`,
        ``,
        `SCHRITT 1 — DRUCKEN:`,
        `  • Gehäuse (1_gehaeuse_farbig): In deiner Wunschfarbe drucken`,
        `    (Empfehlung: PETG oder PLA, 0,20 mm Schichthöhe, 2–3 Wandlinien, 15 % Füllung).`,
        `  • Leucht-Deckel (2_leucht_deckel_weiss): Unbedingt in MATTWEISS / MILCHWEISS`,
        `    drucken (0,20 mm Schichthöhe), damit das Licht später schön weich leuchtet.`,
        ``,
        `SCHRITT 2 — BUCHSTABEN ZUSAMMENKLEBEN:`,
        `  • Innen am Boden jedes Gehäuses steht eine kleine Zahl (1 bis ${modularParts.length}).`,
        `  • Lege die Buchstaben von links nach rechts in dieser Reihenfolge nebeneinander:`,
        ...orderLines,
        `  • Die Buchstaben greifen seitlich in passende Taschen ineinander.`,
        `    Gib einfach etwas Sekundenkleber an die Kontaktstellen und drücke sie fest.`,
        ``,
        `SCHRITT 3 — LED-STREIFEN EINLEGEN:`,
        `  • Schiebe ein 5V-USB-LED-Band (am besten ein 5V COB-LED-Band) durch den`,
        `    Kabeleingang ins erste Gehäuse.`,
        `  • Führe das LED-Band einfach durch die fertigen Verbindungskanäle von`,
        `    Buchstabe zu Buchstabe und klebe es innen an der Wand oder am Boden fest.`,
        ``,
        `SCHRITT 4 — WEISSE DECKEL EINKLIPSEN & FERTIG:`,
        `  • Drücke die weißen Leucht-Deckel von vorne sanft auf die kleine Innenstufe,`,
        `    bis sie bündig sitzen.`,
        `  • Jetzt kannst du die fertige Lampe einfach aufs Regal stellen oder hinten`,
        `    an den integrierten Schlüsselloch-Ösen an der Wand aufhängen!`,
        ...(mountSpacingLine ? [mountSpacingLine] : []),
        ``,
        `--------------------------------------------------------------------`,
        `  SCHRIFTART- & SICHERHEITSHINWEIS`,
        `--------------------------------------------------------------------`,
        `• ${fontInfoLine}`,
        `  (Vollständige Lizenztexte unter https://openfontlicense.org & https://www.apache.org/licenses/LICENSE-2.0)`,
        `• Sicherheitshinweis: Verwende in 3D-gedruckten Gehäusen ausschließlich geprüfte`,
        `  5V-Kleinspannungs-LEDs (USB / SELV) mit geringer Wärmeentwicklung. Bereitstellung`,
        `  der generierten 3D-Daten erfolgt unentgeltlich und ohne Gewähr.`,
      ].join('\r\n');

      zip.file('README_ANLEITUNG.txt', readmeTxt);

      const suffix =
        scope === 'all' ? 'komplett_set' : scope === 'bodies' ? 'alle_gehaeuse' : 'alle_deckel';
      const blob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(blob, `${exportBaseName}_${suffix}.zip`);
      return;
    }

    // Single-piece ZIP (Symbol, Image, or Single-Piece Text)
    if (signResult.bodyMesh.triangleCount > 0) {
      zip.file(
        `${exportBaseName}_gehaeuse.stl`,
        exportBinarySTL(signResult.bodyMesh, `${exportBaseName}_gehaeuse`)
      );
    }
    if (signResult.coverMesh.triangleCount > 0) {
      zip.file(
        `${exportBaseName}_leucht_deckel.stl`,
        exportBinarySTL(signResult.coverMesh, `${exportBaseName}_deckel`)
      );
    }
    const bw = (signResult.bodyMesh.bounds.maxX - signResult.bodyMesh.bounds.minX).toFixed(0);
    const bh = (signResult.bodyMesh.bounds.maxY - signResult.bodyMesh.bounds.minY).toFixed(0);
    const bt = (signResult.bodyMesh.bounds.maxZ - signResult.bodyMesh.bounds.minZ).toFixed(0);
    zip.file(
      'README_ANLEITUNG.txt',
      [
        `====================================================================`,
        `  VIELEN DANK FÜR DIE NUTZUNG VON ${SITE_CONFIG.siteName.toUpperCase()}!`,
        `====================================================================`,
        `Dein Motiv: ${exportBaseName} (Außenmaße: ca. ${bw} x ${bh} x ${bt} mm)`,
        ``,
        `KLEINES DANKESCHÖN / KAFFEEKASSE (FREIWILLIG):`,
        `Ich stelle dir dieses Open-Source-Tool komplett kostenlos zur Verfügung.`,
        `Wenn dir der Generator Zeit gespart hat, freue ich mich riesig über einen`,
        `kleinen Kaffee / ein freiwilliges Trinkgeld:`,
        `-> PayPal.Me (freier Betrag): ${SITE_CONFIG.support.paypalMeDirectUrl}`,
        `-> Schneller ${SITE_CONFIG.support.defaultAmountEur}-€-Kaffee: ${tipUrl}`,
        `-> Projekt-Website: ${SITE_CONFIG.siteUrl}`,
        ``,
        `--------------------------------------------------------------------`,
        `  GANZ EINFACHE ANLEITUNG IN 3 SCHRITTEN`,
        `--------------------------------------------------------------------`,
        `1. DRUCKEN (OHNE STÜTZSTRUKTUR):`,
        `   • ${exportBaseName}_gehaeuse.stl in deiner Wunschfarbe drucken (PETG oder PLA, 0,20 mm).`,
        `   • ${exportBaseName}_leucht_deckel.stl in MATTWEISS / MILCHWEISS drucken (0,20 mm).`,
        `2. LED EINLEGEN:`,
        `   • Einen geprüften 5V-USB-LED-Streifen innen im Gehäuse einkleben.`,
        `3. DECKEL AUFSETZEN:`,
        `   • Den weißen Leucht-Deckel von vorne auf die Innenstufe drücken — fertig!`,
        ``,
        `--------------------------------------------------------------------`,
        `  SCHRIFTART- & SICHERHEITSHINWEIS`,
        `--------------------------------------------------------------------`,
        `• ${fontInfoLine}`,
        `• Sicherheitshinweis: Bitte ausschließlich geprüfte 5V-Kleinspannungs-LEDs (USB / SELV)`,
        `  mit geringer Wärmeentwicklung nutzen. Bereitstellung der 3D-Daten ohne Gewähr.`,
      ].join('\r\n')
    );
    const blob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(blob, `${exportBaseName}_led_schild.zip`);
  };

  const handleDownloadBatchZip = (scope: 'all' | 'bodies' | 'covers') => {
    if (!signResult) return;
    const suffix =
      modularParts && modularParts.length > 0
        ? scope === 'all'
          ? 'komplett_set'
          : scope === 'bodies'
            ? 'alle_gehaeuse'
            : 'alle_deckel'
        : 'led_schild';
    requestDownload(`${exportBaseName}_${suffix}.zip`, () => {
      void executeDownloadBatchZip(scope);
    });
  };

  const applySizePreset = (preset: 'compact' | 'medium' | 'large') => {
    if (isModularActive) {
      if (preset === 'compact') {
        setParams({
          ...params,
          targetHeightMm: 90,
          outerWallMm: 4.6,
          totalHeightMm: 36,
          ledgeHeightMm: 22,
        });
      } else if (preset === 'medium') {
        setParams({
          ...params,
          targetHeightMm: 120,
          outerWallMm: 5.5,
          totalHeightMm: 42,
          ledgeHeightMm: 26,
        });
      } else {
        setParams({
          ...params,
          targetHeightMm: 150,
          outerWallMm: 6.5,
          totalHeightMm: 48,
          ledgeHeightMm: 30,
        });
      }
    } else {
      if (preset === 'compact') {
        setParams({
          ...params,
          targetHeightMm: 65,
          outerWallMm: 4.0,
          totalHeightMm: 35,
          ledgeHeightMm: 22,
        });
      } else if (preset === 'medium') {
        setParams({
          ...params,
          targetHeightMm: 120,
          outerWallMm: 6.0,
          totalHeightMm: 42,
          ledgeHeightMm: 26,
        });
      } else {
        setParams({
          ...params,
          targetHeightMm: 175,
          outerWallMm: 7.5,
          totalHeightMm: 50,
          ledgeHeightMm: 30,
        });
      }
    }
    setReframeKey((k) => k + 1);
  };

  const bodyDim = signResult?.bodyMesh.triangleCount
    ? {
      w: signResult.bodyMesh.bounds.maxX - signResult.bodyMesh.bounds.minX,
      h: signResult.bodyMesh.bounds.maxY - signResult.bodyMesh.bounds.minY,
      z: signResult.bodyMesh.bounds.maxZ - signResult.bodyMesh.bounds.minZ,
    }
    : null;

  const coverDim = signResult?.coverMesh.triangleCount
    ? {
      w: signResult.coverMesh.bounds.maxX - signResult.coverMesh.bounds.minX,
      h: signResult.coverMesh.bounds.maxY - signResult.coverMesh.bounds.minY,
      z: signResult.coverMesh.bounds.maxZ - signResult.coverMesh.bounds.minZ,
    }
    : null;

  const maxPartSpan = useMemo(() => {
    if (!modularParts || modularParts.length === 0) return null;
    let maxW = 0;
    let maxH = 0;
    for (const p of modularParts) {
      if (p.partBoundsMm.w > maxW) maxW = p.partBoundsMm.w;
      if (p.partBoundsMm.h > maxH) maxH = p.partBoundsMm.h;
    }
    return { w: maxW, h: maxH };
  }, [modularParts]);

  const exceedsBed = useMemo(() => {
    if (modularParts && modularParts.length > 0 && maxPartSpan) {
      return maxPartSpan.w > 256 || maxPartSpan.h > 256;
    }
    return bodyDim ? bodyDim.w > 256 || bodyDim.h > 256 : false;
  }, [modularParts, maxPartSpan, bodyDim]);

  const handleAutoFitToBed = () => {
    const activeSpan =
      modularParts && maxPartSpan
        ? Math.max(maxPartSpan.w, maxPartSpan.h)
        : bodyDim
          ? Math.max(bodyDim.w, bodyDim.h)
          : 0;
    if (activeSpan <= 250) return;
    const wallAllowance = params.outerWallMm * 2 + 4;
    const currentShapeSpan = Math.max(20, activeSpan - wallAllowance);
    const targetSafeSpan = 240 - wallAllowance;
    const ratio = targetSafeSpan / currentShapeSpan;
    const nextHeight = Math.max(35, Math.floor(params.targetHeightMm * ratio));
    setParams({ ...params, targetHeightMm: nextHeight });
    setReframeKey((k) => k + 1);
  };

  const filteredFonts = useMemo(() => {
    if (fontCategory === 'all') return BUILTIN_FONTS;
    return BUILTIN_FONTS.filter((f) => f.category === fontCategory);
  }, [fontCategory]);

  const previewSampleWord = (textValue.trim().split(/\r?\n/)[0] || 'NAME').slice(0, 12);

  return (
    <div
      className="configurator-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingOver(false);
      }}
      onDrop={handleDrop}
    >
      {/* Subtle File Drop Overlay */}
      {draggingOver && (
        <div className="drop-backdrop">
          <div className="drop-dialog">
            <Upload size={28} strokeWidth={1.75} />
            <h3>{isDE ? 'Datei ablegen' : 'Drop file here'}</h3>
            <p>
              {isDE
                ? 'Schriftart (.ttf, .otf, .woff), SVG-Grafik oder Bild (PNG, JPG, WebP)'
                : 'Font (.ttf, .otf, .woff), SVG vector, or image (PNG, JPG, WebP)'}
            </p>
          </div>
        </div>
      )}

      {/* LEFT: Spacious, Calm 3D Studio Stage */}
      <main className="studio-stage" aria-label="3D-Vorschau">
        <div className="stage-topbar">
          <div className="stage-brand-group">
            <BrandLogo />
            <button
              type="button"
              className="quiet-pill-btn"
              onClick={startGuidedTour}
              title={isDE ? 'Kurzes 9-Schritte-Tutorial starten' : 'Start 9-step guided tour'}
            >
              <Sparkles size={14} />
              <span>{isDE ? 'Tutorial' : 'Tour'}</span>
            </button>
            <button
              type="button"
              className="quiet-pill-btn"
              onClick={() => setLegalModalTab('faq')}
            >
              <Info size={15} />
              <span>{isDE ? 'Funktionsweise & FAQ' : 'How It Works & FAQ'}</span>
            </button>
            <button
              type="button"
              className="quiet-pill-btn"
              onClick={handleToggleLang}
              title={isDE ? 'Switch language to English' : 'Sprache auf Deutsch wechseln'}
            >
              <Globe size={14} />
              <span>{isDE ? 'DE · EN' : 'EN · DE'}</span>
            </button>
          </div>

          {bodyDim && (
            <div className={`stage-status-pill ${exceedsBed ? 'is-warn' : ''}`}>
              <span className="status-dot" />
              {modularParts && modularParts.length > 0 && maxPartSpan ? (
                <>
                  <span>
                    {isDE ? 'Gesamt' : 'Total'} {(bodyDim.w / 10).toFixed(1)} ×{' '}
                    {(bodyDim.h / 10).toFixed(1)} cm
                  </span>
                  <span className="status-sep">·</span>
                  <span>
                    {modularParts.length} {isDE ? 'Teile' : 'parts'} (max.{' '}
                    {maxPartSpan.w.toFixed(0)} × {maxPartSpan.h.toFixed(0)} mm)
                  </span>
                </>
              ) : (
                <>
                  <span>
                    {bodyDim.w.toFixed(0)} × {bodyDim.h.toFixed(0)} × {bodyDim.z.toFixed(0)} mm
                  </span>
                  <span className="status-sep">·</span>
                  <span>
                    {exceedsBed
                      ? isDE
                        ? 'Größer als 256 mm Druckbett'
                        : 'Larger than 256 mm bed'
                      : isDE
                        ? 'Passt aufs Druckbett'
                        : 'Fits 256 mm bed'}
                  </span>
                </>
              )}
              {exceedsBed && (
                <button type="button" className="inline-fix-link" onClick={handleAutoFitToBed}>
                  {isDE ? 'Anpassen' : 'Auto-fit'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* 3D / 2D Canvas */}
        <div className="stage-canvas-wrap">
          {stageTab === '3d' ? (
            <Preview3D
              bodyMesh={signResult?.bodyMesh ?? null}
              coverMesh={signResult?.coverMesh ?? null}
              modularParts={modularParts}
              focusedPartIndex={focusedPartIndex}
              params={params}
              viewMode={viewMode}
              bodyColor={bodyColor}
              coverColor={coverColor}
              ledGlow={ledGlow}
              isDark={isDark}
              reframeKey={reframeKey}
              cameraRequest={cameraRequest}
              onUserInteract={handleUserCameraInteract}
            />
          ) : (
            <Preview2D debug={signResult?.debug ?? null} isDark={isDark} lang={lang} />
          )}
        </div>

        {isComputing && (
          <div className="stage-computing">
            {isDE ? 'Aktualisiere Modell…' : 'Updating 3D model…'}
          </div>
        )}

        {focusedPartIndex !== null && modularParts && (
          <div className="stage-focus-banner">
            <span>
              {isDE ? 'Fokus: Buchstabe' : 'Focus: Letter'}{' '}
              <strong>
                {modularParts.find((p) => p.index === focusedPartIndex)?.displayLabel}
              </strong>
            </span>
            <button
              type="button"
              onClick={releaseSpotLock}
            >
              {isDE ? 'Alle zeigen ×' : 'Show all ×'}
            </button>
          </div>
        )}

        {/* Bottom Floating Dock */}
        <div className="stage-dock-wrap">
          <div className="stage-dock" data-tour="stage-dock" role="toolbar" aria-label="Ansicht steuern">
            <div className="dock-segment">
              {(
                [
                  ['assembled', isDE ? 'Vorschau' : 'Preview'],
                  ['inspect', isDE ? 'Innenblick' : 'Inside View'],
                  ['exploded', isDE ? 'Explosion' : 'Exploded'],
                  ['printBed', isDE ? 'Druckbett' : 'Print Bed'],
                ] as [ViewMode, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`dock-btn ${stageTab === '3d' && viewMode === id ? 'active' : ''}`}
                  onClick={() => {
                    setStageTab('3d');
                    setViewMode(id);
                    if (id === 'printBed' || id === 'exploded') {
                      setIsSpotLocked(false);
                      setManualMoveWhileLocked(false);
                      setReframeKey((k) => k + 1);
                    }
                  }}
                >
                  {label}
                </button>
              ))}
              {(viewMode === 'bodyOnly' || viewMode === 'coverOnly') && stageTab === '3d' && (
                <button
                  type="button"
                  className="dock-btn active"
                  onClick={() => setViewMode('assembled')}
                >
                  {viewMode === 'bodyOnly'
                    ? isDE
                      ? 'Nur Gehäuse ×'
                      : 'Housing only ×'
                    : isDE
                      ? 'Nur Deckel ×'
                      : 'Cover only ×'}
                </button>
              )}
              <button
                type="button"
                className={`dock-btn ${stageTab === '2d' ? 'active' : ''}`}
                onClick={() => setStageTab('2d')}
              >
                {isDE ? '2D-Schnitt' : '2D Cross-Section'}
              </button>
            </div>

            <div className="dock-divider" />

            <button
              type="button"
              className={`dock-icon-btn ${ledGlow ? 'glow-on' : ''}`}
              onClick={() => setLedGlow((v) => !v)}
              title={isDE ? 'LED-Beleuchtung ein- oder ausschalten' : 'Toggle LED illumination'}
            >
              <Lightbulb size={16} />
              <span>{isDE ? 'Licht' : 'Glow'}</span>
            </button>

            {stageTab === '3d' && (
              <>
                <button
                  type="button"
                  disabled={!isSpotLocked}
                  className={`dock-unlock-btn ${isSpotLocked ? 'is-lit' : ''} ${manualMoveWhileLocked ? 'is-attention' : ''
                    }`}
                  onClick={releaseSpotLock}
                  title={
                    isSpotLocked
                      ? isDE
                        ? 'Spot-Fokus lösen und Kamera wieder frei auf das gesamte Modell zentrieren'
                        : 'Unlock spot focus and re-center camera on the whole model'
                      : isDE
                        ? 'Kein Spot-Fokus aktiv'
                        : 'No spot lock active'
                  }
                  aria-label={isDE ? 'Spot-Fokus lösen' : 'Unlock spot focus'}
                >
                  <LockOpen size={15} />
                  {isSpotLocked && <span>{isDE ? 'Fokus lösen' : 'Unlock Focus'}</span>}
                </button>

                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={releaseSpotLock}
                  title={isDE ? 'Ansicht zentrieren' : 'Center view'}
                  aria-label={isDE ? 'Ansicht zentrieren' : 'Center view'}
                >
                  <Focus size={16} />
                </button>
              </>
            )}
          </div>
        </div>
      </main>

      {/* RIGHT: Calm, Breathable Step-by-Step Configurator Panel */}
      <aside className="config-panel" aria-label="Konfigurator">
        <nav className="stepper" aria-label="Konfigurationsschritte">
          {(
            [
              [1, isDE ? 'Motiv' : 'Design'],
              [2, isDE ? 'Aufbau' : 'Structure'],
              [3, 'Export'],
            ] as [ConfigStep, string][]
          ).map(([num, label]) => {
            const isActive = step === num;
            const isDone = step > num;
            return (
              <button
                key={num}
                type="button"
                className={`step-pill ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                onClick={() => setStep(num)}
              >
                <span className="step-index">
                  {isDone ? <Check size={13} strokeWidth={2.5} /> : num}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="panel-scroll">
          {/* =========================================
             STEP 1: MOTIV
             ========================================= */}
          {step === 1 && (
            <div className="step-section">
              <header className="section-header">
                <h2>{isDE ? 'Dein Motiv' : 'Your Design'}</h2>
                <p>
                  {isDE
                    ? 'Gib einen Namen ein oder nutze ein fertiges Symbol bzw. eigenes Bild.'
                    : 'Enter a name or choose a ready-made symbol or custom image.'}
                </p>
              </header>

              <div
                className="segmented-control"
                data-tour="source-tabs"
                role="tablist"
                aria-label="Motiv-Quelle"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'text'}
                  className={`seg-btn ${inputMode === 'text' ? 'active' : ''}`}
                  onClick={() => {
                    setInputMode('text');
                    setReframeKey((k) => k + 1);
                  }}
                >
                  <Type size={16} />
                  <span>Text</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'svg'}
                  className={`seg-btn ${inputMode === 'svg' ? 'active' : ''}`}
                  onClick={() => {
                    setInputMode('svg');
                    setReframeKey((k) => k + 1);
                  }}
                >
                  <Shapes size={16} />
                  <span>{isDE ? 'Symbol' : 'Icons'}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'image'}
                  className={`seg-btn ${inputMode === 'image' ? 'active' : ''}`}
                  onClick={() => {
                    setInputMode('image');
                    setReframeKey((k) => k + 1);
                  }}
                >
                  <ImageIcon size={16} />
                  <span>{isDE ? 'Bild' : 'Image'}</span>
                </button>
              </div>

              {inputMode === 'text' && (
                <div className="control-stack">
                  <div className="tour-group-stack" data-tour="name-and-font">
                    <div className="field-group">
                      <label htmlFor="sign-text-input" className="field-label">
                        {isDE ? 'Name oder Wunschtext' : 'Name or Custom Text'}
                      </label>
                      <input
                        id="sign-text-input"
                        type="text"
                        maxLength={MAX_TEXT_LENGTH}
                        className="text-input-lg"
                        value={textValue}
                        onChange={(e) => setTextValue(e.target.value)}
                        placeholder="NAME"
                      />
                    </div>

                    <div className="field-group">
                      <div className="label-row">
                        <span className="field-label">{isDE ? 'Schriftart' : 'Font Family'}</span>
                        <span className="subtle-meta">
                          {fontLoading
                            ? isDE
                              ? 'Lädt…'
                              : 'Loading…'
                            : isDE
                              ? `${BUILTIN_FONTS.length} freie Schriften`
                              : `${BUILTIN_FONTS.length} free fonts`}
                        </span>
                      </div>

                      <div className="filter-pills">
                        {FONT_CATEGORIES.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            className={`filter-pill ${fontCategory === cat.id ? 'active' : ''}`}
                            onClick={() => setFontCategory(cat.id)}
                          >
                            {isDE ? cat.label : cat.labelEn}
                          </button>
                        ))}
                      </div>

                      <div className="font-tile-grid" role="listbox" aria-label="Schriftarten">
                        {filteredFonts.map((f) => {
                          const isSelected = selectedFontId === f.id;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              className={`font-tile ${isSelected ? 'active' : ''}`}
                              onClick={() => setSelectedFontId(f.id)}
                              title={
                                isDE
                                  ? `${f.name} — ${f.subtitle}`
                                  : `${f.name} (${f.license.replace('Frei', 'Free')})`
                              }
                            >
                              <span
                                className="font-tile-sample"
                                style={{
                                  fontFamily: `'${f.cssFamily}', sans-serif`,
                                  fontWeight: f.cssWeight,
                                }}
                              >
                                {previewSampleWord}
                              </span>
                              <span className="font-tile-name">{f.name}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="quiet-actions-row">
                        <button
                          type="button"
                          className="subtle-license-btn"
                          onClick={() => setLegalModalTab('licenses')}
                          title={
                            isDE
                              ? 'Schriftlizenzen (SIL OFL 1.1 & Apache 2.0) anzeigen'
                              : 'View font licenses (SIL OFL 1.1 & Apache 2.0)'
                          }
                        >
                          {customFontName && selectedFontId === 'custom'
                            ? isDE
                              ? `Eigene Schrift: ${customFontName} (eigene Lizenz beachten)`
                              : `Custom font: ${customFontName} (check license)`
                            : isDE
                              ? `✓ Alle ${BUILTIN_FONTS.length} Schriften frei (SIL OFL / Apache 2.0) · Lizenzhinweis`
                              : `✓ All ${BUILTIN_FONTS.length} fonts free (SIL OFL / Apache 2.0) · License info`}
                        </button>
                        <button
                          type="button"
                          className="text-link-btn"
                          onClick={() => fontInputRef.current?.click()}
                        >
                          <Upload size={14} />
                          <span>{isDE ? 'Eigene Schrift laden' : 'Upload font'}</span>
                        </button>
                        <input
                          ref={fontInputRef}
                          type="file"
                          accept=".ttf,.otf,.woff"
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleFontUpload(f);
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {!modularConfig.enabled && (
                    <div className="disclosure-box">
                      <button
                        type="button"
                        className="disclosure-trigger"
                        aria-expanded={showSpacingControl}
                        onClick={() => setShowSpacingControl((v) => !v)}
                      >
                        <span>
                          {isDE
                            ? `Zeichenabstand anpassen (${letterSpacingMm.toFixed(1)} mm)`
                            : `Adjust letter spacing (${letterSpacingMm.toFixed(1)} mm)`}
                        </span>
                        {showSpacingControl ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </button>

                      {showSpacingControl && (
                        <div className="disclosure-content">
                          <div className="preset-row-3">
                            <button
                              type="button"
                              className={`choice-pill ${letterSpacingMm === 4 ? 'active' : ''}`}
                              onClick={() => setLetterSpacingMm(4)}
                            >
                              {isDE ? 'Weit (+4 mm)' : 'Wide (+4 mm)'}
                            </button>
                            <button
                              type="button"
                              className={`choice-pill ${letterSpacingMm === 0 ? 'active' : ''}`}
                              onClick={() => setLetterSpacingMm(0)}
                            >
                              Normal (0 mm)
                            </button>
                            <button
                              type="button"
                              className={`choice-pill ${letterSpacingMm === -3 ? 'active' : ''}`}
                              onClick={() => setLetterSpacingMm(-3)}
                            >
                              {isDE ? 'Verbunden (-3 mm)' : 'Connected (-3 mm)'}
                            </button>
                          </div>
                          <input
                            type="range"
                            min={-15}
                            max={25}
                            step={0.5}
                            value={letterSpacingMm}
                            onChange={(e) => setLetterSpacingMm(Number(e.target.value))}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* SVG MODE */}
              {inputMode === 'svg' && (
                <div className="control-stack">
                  <div className="field-group">
                    <div className="label-row">
                      <span className="field-label">{isDE ? 'Vorlagen' : 'Presets'}</span>
                      <span className="subtle-meta">
                        {SVG_PRESETS.length} {isDE ? 'Symbole' : 'icons'}
                      </span>
                    </div>
                    <div className="symbol-grid">
                      {SVG_PRESETS.map((p) => {
                        const isSelected = activePresetId
                          ? activePresetId === p.id
                          : svgName === p.name;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className={`symbol-tile ${isSelected ? 'active' : ''}`}
                            onClick={() => {
                              setActivePresetId(p.id);
                              setSvgContent(p.svg);
                              setSvgName(p.name);
                              setErrorMsg(null);
                              setReframeKey((k) => k + 1);
                            }}
                          >
                            <span className="symbol-emoji" aria-hidden="true">
                              {p.emoji}
                            </span>
                            <span>{isDE ? p.name : p.nameEn}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="upload-card" onClick={() => svgInputRef.current?.click()}>
                    <Upload size={20} strokeWidth={1.75} />
                    <div>
                      <strong>{isDE ? 'Eigene SVG-Datei wählen' : 'Choose custom SVG file'}</strong>
                      <span>
                        {isDE
                          ? `Oder per Drag & Drop ablegen · Aktiv: ${svgName}`
                          : `Or drag & drop anywhere · Active: ${svgName}`}
                      </span>
                    </div>
                    <input
                      ref={svgInputRef}
                      type="file"
                      accept=".svg,image/svg+xml"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSvgFile(f);
                      }}
                    />
                  </div>

                  <div className="disclosure-box">
                    <button
                      type="button"
                      className="disclosure-trigger"
                      aria-expanded={showSvgAdvanced}
                      onClick={() => setShowSvgAdvanced((v) => !v)}
                    >
                      <span>{isDE ? 'SVG-Details anpassen' : 'SVG Curve & Fill Options'}</span>
                      {showSvgAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                    {showSvgAdvanced && (
                      <div className="disclosure-content">
                        <div className="field-group">
                          <label className="field-label-sm">
                            {isDE ? 'Füllregel für Innenformen' : 'Inner Hole Fill Rule'}
                          </label>
                          <select
                            className="clean-select"
                            value={svgFillRule}
                            onChange={(e) =>
                              setSvgFillRule(e.target.value as 'evenodd' | 'nonzero')
                            }
                          >
                            <option value="evenodd">
                              {isDE ? 'Automatisch (Even-Odd)' : 'Automatic (Even-Odd)'}
                            </option>
                            <option value="nonzero">
                              {isDE ? 'Durchgängig (Non-Zero)' : 'Continuous (Non-Zero)'}
                            </option>
                          </select>
                        </div>
                        <div className="field-group">
                          <div className="label-row">
                            <label className="field-label-sm">
                              {isDE ? 'Kurvenauflösung' : 'Curve Smoothness'}
                            </label>
                            <span className="subtle-meta">{svgCurveSegments}</span>
                          </div>
                          <input
                            type="range"
                            min={8}
                            max={48}
                            step={2}
                            value={svgCurveSegments}
                            onChange={(e) => setSvgCurveSegments(Number(e.target.value))}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* IMAGE MODE */}
              {inputMode === 'image' && (
                <div className="control-stack">
                  <div className="upload-card" onClick={() => imgInputRef.current?.click()}>
                    <Upload size={20} strokeWidth={1.75} />
                    <div>
                      <strong>
                        {isDE
                          ? 'Bild auswählen (PNG, JPG, WebP)'
                          : 'Choose image (PNG, JPG, WebP)'}
                      </strong>
                      <span>
                        {isDE
                          ? 'Ideal für Logos, Silhouetten und klare Kontraste'
                          : 'Ideal for logos, silhouettes, and high-contrast artwork'}
                      </span>
                    </div>
                    <input
                      ref={imgInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/bmp"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleImageFile(f);
                      }}
                    />
                  </div>

                  {imageField && (
                    <>
                      <div className="image-thumb-row">
                        <img src={imageField.previewDataUrl} alt={isDE ? 'Vorschau' : 'Preview'} />
                        <div>
                          <strong>{imageField.name}</strong>
                          <span>
                            {isDE ? 'Bild geladen und vektorisiert' : 'Image loaded & vectorized'}
                          </span>
                        </div>
                      </div>

                      <div className="field-group">
                        <span className="field-label">
                          {isDE ? 'Darstellungsart' : 'Lightbox Style'}
                        </span>
                        <div className="option-list">
                          {(
                            [
                              [
                                'filledLightbox',
                                isDE ? 'Lightbox mit Linien' : 'Chambered Lightbox',
                                isDE
                                  ? 'Geschlossene Rückwand, Linien als Stege, helle Kammern leuchten'
                                  : 'Solid backplate, dark lines become internal walls, bright areas glow',
                              ],
                              [
                                'solidSilhouette',
                                isDE ? 'Ganze Silhouette' : 'Solid Silhouette',
                                isDE
                                  ? 'Der gesamte äußere Umriss leuchtet als eine Fläche'
                                  : 'Entire outer silhouette illuminates uniformly',
                              ],
                              [
                                'cutout',
                                isDE ? 'Kontur-Ausschnitt' : 'Contour Cutout',
                                isDE
                                  ? 'Innenflächen bleiben offen ausgeschnitten'
                                  : 'Inner counter-shapes remain open cutouts',
                              ],
                            ] as [ImageFillMode, string, string][]
                          ).map(([modeId, title, desc]) => (
                            <button
                              key={modeId}
                              type="button"
                              className={`option-card ${imageConfig.fillMode === modeId ? 'active' : ''
                                }`}
                              onClick={() =>
                                setImageConfig({ ...imageConfig, fillMode: modeId })
                              }
                            >
                              <strong>{title}</strong>
                              <span>{desc}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="field-group">
                        <div className="label-row">
                          <label className="field-label">
                            {isDE ? 'Helligkeitsschwelle' : 'Brightness Threshold'}
                          </label>
                          <span className="subtle-meta">{imageConfig.threshold}</span>
                        </div>
                        <input
                          type="range"
                          min={15}
                          max={240}
                          value={imageConfig.threshold}
                          onChange={(e) =>
                            setImageConfig({ ...imageConfig, threshold: Number(e.target.value) })
                          }
                        />
                      </div>

                      <label className="clean-checkbox">
                        <input
                          type="checkbox"
                          checked={imageConfig.invert}
                          onChange={(e) =>
                            setImageConfig({ ...imageConfig, invert: e.target.checked })
                          }
                        />
                        <span>{isDE ? 'Hell und Dunkel umkehren' : 'Invert light & dark'}</span>
                      </label>

                      <div className="disclosure-box">
                        <button
                          type="button"
                          className="disclosure-trigger"
                          aria-expanded={showImageAdvanced}
                          onClick={() => setShowImageAdvanced((v) => !v)}
                        >
                          <span>
                            {isDE
                              ? 'Feinabstimmung für Linien & Glättung'
                              : 'Line Weight & Smoothing'}
                          </span>
                          {showImageAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                        {showImageAdvanced && (
                          <div className="disclosure-content">
                            {imageConfig.fillMode === 'filledLightbox' && (
                              <div className="field-group">
                                <div className="label-row">
                                  <label className="field-label-sm">
                                    {isDE ? 'Innenlinien verstärken' : 'Thicken Inner Lines'}
                                  </label>
                                  <span className="subtle-meta">
                                    +{imageConfig.inkBoldMm.toFixed(1)} mm
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={2.0}
                                  step={0.1}
                                  value={imageConfig.inkBoldMm}
                                  onChange={(e) =>
                                    setImageConfig({
                                      ...imageConfig,
                                      inkBoldMm: Number(e.target.value),
                                    })
                                  }
                                />
                              </div>
                            )}

                            <div className="grid-2">
                              <div className="field-group">
                                <div className="label-row">
                                  <label className="field-label-sm">
                                    {isDE ? 'Vor-Glättung' : 'Pre-Blur'}
                                  </label>
                                  <span className="subtle-meta">{imageConfig.blurRadius} px</span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={4}
                                  step={1}
                                  value={imageConfig.blurRadius}
                                  onChange={(e) =>
                                    setImageConfig({
                                      ...imageConfig,
                                      blurRadius: Number(e.target.value),
                                    })
                                  }
                                />
                              </div>

                              <div className="field-group">
                                <div className="label-row">
                                  <label className="field-label-sm">
                                    {isDE ? 'Kurvenrundung' : 'Corner Rounding'}
                                  </label>
                                  <span className="subtle-meta">
                                    {imageConfig.smoothingPasses}×
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={3}
                                  step={1}
                                  value={imageConfig.smoothingPasses}
                                  onChange={(e) =>
                                    setImageConfig({
                                      ...imageConfig,
                                      smoothingPasses: Number(e.target.value),
                                    })
                                  }
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* =========================================
             STEP 2: GRÖSSE & AUFBAU
             ========================================= */}
          {step === 2 && (
            <div className="step-section">
              <header className="section-header">
                <h2>{isDE ? 'Aufbau & Montage' : 'Structure & Mounting'}</h2>
                <p>
                  {isDE
                    ? 'Alles für Kabelkanäle, Klebestellen und Wandhalterung wird vollautomatisch berechnet.'
                    : 'Cable tunnels, interlocking glue pockets, and level wall mounts are generated automatically.'}
                </p>
              </header>

              <div className="control-stack">
                {/* Construction Mode (for Text) */}
                {inputMode === 'text' && (
                  <div className="field-group" data-tour="construction-mode">
                    <span className="field-label">
                      {isDE ? 'Bauweise der Namenslampe' : 'Lamp Construction Mode'}
                    </span>
                    <div className="option-list">
                      <button
                        type="button"
                        className={`option-card ${modularConfig.enabled ? 'active' : ''}`}
                        onClick={() => {
                          setModularConfig({ ...modularConfig, enabled: true });
                          if (params.targetHeightMm < 85) {
                            setParams({
                              ...params,
                              targetHeightMm: 120,
                              outerWallMm: 5.5,
                              totalHeightMm: 42,
                              ledgeHeightMm: 26,
                            });
                          }
                          setReframeKey((k) => k + 1);
                        }}
                      >
                        <strong>
                          {isDE
                            ? 'Steck- & Klebebuchstaben (Empfohlen)'
                            : 'Interlocking Modular Letters (Recommended)'}
                        </strong>
                        <span>
                          {isDE
                            ? 'Einzeln druckbare Buchstaben mit passgenauen Klebetaschen, durchgehenden LED-Kanälen, Nummerierung & Wandhaltern — ideal auch für große Namen.'
                            : 'Individually printable letters with precision glue pockets, internal LED channels, floor numbering & wall mounts — fits any print bed.'}
                        </span>
                      </button>

                      <button
                        type="button"
                        className={`option-card ${!modularConfig.enabled ? 'active' : ''}`}
                        onClick={() => {
                          setModularConfig({ ...modularConfig, enabled: false });
                          if (params.targetHeightMm > 85) {
                            setParams({
                              ...params,
                              targetHeightMm: 65,
                              outerWallMm: 4.0,
                              totalHeightMm: 35,
                              ledgeHeightMm: 22,
                            });
                          }
                          setReframeKey((k) => k + 1);
                        }}
                      >
                        <strong>{isDE ? 'Komplett am Stück' : 'Single-Piece Sign'}</strong>
                        <span>
                          {isDE
                            ? 'Gesamter Schriftzug als ein einziges Bauteil (für kleinere Schilder bis 256 mm Gesamtbreite).'
                            : 'Entire word exported as one single housing + cover (for compact signs up to 256 mm total width).'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Size Selection */}
                <div className="tour-group-stack" data-tour="size-and-cable">
                  <div className="field-group">
                    <div className="label-row">
                      <label htmlFor="height-slider" className="field-label">
                        {isModularActive
                          ? isDE
                            ? 'Buchstabenhöhe'
                            : 'Letter Height'
                          : isDE
                            ? 'Motiv-Höhe'
                            : 'Design Height'}
                      </label>
                      <span className="value-readout">{params.targetHeightMm} mm</span>
                    </div>

                    <div className="preset-row-3">
                      <button
                        type="button"
                        className={`choice-pill ${params.targetHeightMm === (isModularActive ? 90 : 65) ? 'active' : ''
                          }`}
                        onClick={() => applySizePreset('compact')}
                      >
                        {isModularActive
                          ? `${isDE ? 'Kompakt' : 'Compact'} · 90 mm`
                          : `${isDE ? 'Kompakt' : 'Compact'} · 65 mm`}
                      </button>
                      <button
                        type="button"
                        className={`choice-pill ${params.targetHeightMm === 120 ? 'active' : ''}`}
                        onClick={() => applySizePreset('medium')}
                      >
                        Standard · 120 mm
                      </button>
                      <button
                        type="button"
                        className={`choice-pill ${params.targetHeightMm === (isModularActive ? 150 : 175) ? 'active' : ''
                          }`}
                        onClick={() => applySizePreset('large')}
                      >
                        {isModularActive
                          ? `${isDE ? 'Groß' : 'Large'} · 150 mm`
                          : `${isDE ? 'Groß' : 'Large'} · 175 mm`}
                      </button>
                    </div>

                    <input
                      id="height-slider"
                      type="range"
                      min={40}
                      max={230}
                      step={5}
                      value={params.targetHeightMm}
                      onChange={(e) =>
                        setParams({ ...params, targetHeightMm: Number(e.target.value) })
                      }
                    />

                    {bodyDim && (
                      <div className="subtle-meta">
                        {isModularActive && maxPartSpan
                          ? isDE
                            ? `Fertige Lampenbreite: ${(bodyDim.w / 10).toFixed(1)} cm · Größter Buchstabe: ${maxPartSpan.w.toFixed(0)} × ${maxPartSpan.h.toFixed(0)} mm`
                            : `Total lamp width: ${(bodyDim.w / 10).toFixed(1)} cm · Largest letter: ${maxPartSpan.w.toFixed(0)} × ${maxPartSpan.h.toFixed(0)} mm`
                          : isDE
                            ? `Außenmaße: ${bodyDim.w.toFixed(0)} × ${bodyDim.h.toFixed(0)} × ${bodyDim.z.toFixed(0)} mm`
                            : `Outer dimensions: ${bodyDim.w.toFixed(0)} × ${bodyDim.h.toFixed(0)} × ${bodyDim.z.toFixed(0)} mm`}
                      </div>
                    )}
                  </div>

                  {isModularActive && (
                    <div className="field-group">
                      <span className="field-label">
                        {isDE ? 'Kabeleingang für LED-Streifen' : 'LED Power Cable Entry'}
                      </span>
                      <div className="preset-row-4">
                        {(
                          [
                            ['left', isDE ? 'Links' : 'Left'],
                            ['right', isDE ? 'Rechts' : 'Right'],
                            ['back', isDE ? 'Rückwand' : 'Back'],
                            ['none', isDE ? 'Keiner' : 'None'],
                          ] as [CableEntryMode, string][]
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            className={`choice-pill ${modularConfig.cableEntry === id ? 'active' : ''
                              }`}
                            onClick={() => {
                              setModularConfig({ ...modularConfig, cableEntry: id });
                              if (id !== 'none') {
                                triggerFocusOnce('cableEntry', 'cableEntry', () => {
                                  if (viewMode === 'printBed') setViewMode('assembled');
                                });
                              }
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <span className="subtle-meta">
                        {isDE
                          ? 'Verbindungskanäle zwischen allen Buchstaben werden automatisch erzeugt (Tipp: unten auf „Innenblick“ klicken).'
                          : 'Internal LED channels between letters are cut automatically (Tip: click "Inside View" in the bottom bar).'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="tour-group-stack" data-tour="mount-and-color">
                  {isModularActive ? (
                    <div className="field-group">
                      <span className="field-label">
                        {isDE ? 'Aufstellung & Wandmontage' : 'Shelf Stand & Wall Mounting'}
                      </span>
                      <div className="checkbox-card-stack">
                        <label className="checkbox-card">
                          <input
                            type="checkbox"
                            checked={modularConfig.alignBottom}
                            onChange={(e) => {
                              const nextVal = e.target.checked;
                              setModularConfig({
                                ...modularConfig,
                                alignBottom: nextVal,
                              });
                              if (nextVal) {
                                triggerFocusOnce('alignBottom', 'alignBottom', () => {
                                  if (viewMode === 'printBed') setViewMode('assembled');
                                });
                              }
                            }}
                          />
                          <div>
                            <strong>
                              {isDE
                                ? 'Standfest ausrichten (Regal & Tisch)'
                                : 'Flat Shelf Alignment'}
                            </strong>
                            <span>
                              {isDE
                                ? 'Alle Buchstaben stehen unten exakt auf einer Linie'
                                : 'Aligns all letters on one flat horizontal baseline'}
                            </span>
                          </div>
                        </label>

                        <label className="checkbox-card">
                          <input
                            type="checkbox"
                            checked={modularConfig.wallMountEnabled}
                            onChange={(e) => {
                              const nextVal = e.target.checked;
                              setModularConfig({
                                ...modularConfig,
                                wallMountEnabled: nextVal,
                              });
                              if (nextVal) {
                                triggerFocusOnce('wallMounts', 'wallMounts', () => {
                                  if (viewMode === 'printBed') setViewMode('assembled');
                                });
                              }
                            }}
                          />
                          <div>
                            <strong>
                              {isDE
                                ? 'Wandaufhängung integrieren'
                                : 'Integrated Keyhole Wall Mounts'}
                            </strong>
                            <span>
                              {signResult?.debug.landmarks?.wallMounts &&
                                signResult.debug.landmarks.wallMounts.length >= 2
                                ? isDE
                                  ? `Exakt auf einer Höhe ausgerichtet (Bohrabstand waagerecht: ${Math.abs(
                                    signResult.debug.landmarks.wallMounts[
                                      signResult.debug.landmarks.wallMounts.length - 1
                                    ].x - signResult.debug.landmarks.wallMounts[0].x
                                  ).toFixed(0)} mm)`
                                  : `Spirit-level aligned on one height (horizontal drill spacing: ${Math.abs(
                                    signResult.debug.landmarks.wallMounts[
                                      signResult.debug.landmarks.wallMounts.length - 1
                                    ].x - signResult.debug.landmarks.wallMounts[0].x
                                  ).toFixed(0)} mm)`
                                : isDE
                                  ? 'Versenkte Schlüsselloch-Aufnahmen auf einer gemeinsamen Höhe (inkl. Innenschutzkappe)'
                                  : 'Recessed keyhole hangers aligned at identical height'}
                            </span>
                          </div>
                        </label>
                      </div>
                    </div>
                  ) : (
                    /* Single-Piece Connection Mode */
                    <div className="field-group">
                      <span className="field-label">
                        {inputMode === 'text'
                          ? isDE
                            ? 'Ausführung der Buchstaben'
                            : 'Letter Backing Style'
                          : isDE
                            ? 'Ausführung des Motivs'
                            : 'Shape Backing Style'}
                      </span>
                      <div className="option-list">
                        {(
                          [
                            [
                              'none',
                              isDE
                                ? 'Freie Kontur ohne Steg (Standard)'
                                : 'Free Contour (Default)',
                              isDE
                                ? 'Reine Motivform ohne Verbindungsleiste darunter'
                                : 'Pure shape silhouette without any bottom bar',
                            ],
                            [
                              'silhouettePlate',
                              isDE ? 'Geschlossene Rückplatte' : 'Connected Backplate',
                              isDE
                                ? 'Verbindet alle Elemente flächig auf einer Platte'
                                : 'Unites separate islands onto one smooth backing plate',
                            ],
                          ] as [BridgeMode, string, string][]
                        ).map(([mode, title, desc]) => (
                          <button
                            key={mode}
                            type="button"
                            className={`option-card ${params.bridgeMode === mode ? 'active' : ''}`}
                            onClick={() => setParams({ ...params, bridgeMode: mode })}
                          >
                            <strong>{title}</strong>
                            <span>{desc}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Clean Color Swatches */}
                  <div className="field-group">
                    <span className="field-label">
                      {isDE ? 'Gehäusefarbe (Vorschau)' : 'Housing Color (Preview)'}
                    </span>
                    <div className="swatch-row">
                      {BODY_SWATCHES.map((s) => (
                        <button
                          key={s.color}
                          type="button"
                          className={`swatch-circle ${bodyColor.toLowerCase() === s.color ? 'active' : ''
                            }`}
                          style={{ backgroundColor: s.color }}
                          onClick={() => setBodyColor(s.color)}
                          title={isDE ? s.label : s.labelEn}
                          aria-label={isDE ? s.label : s.labelEn}
                        />
                      ))}
                      <ColorWheelPicker
                        value={bodyColor}
                        onChange={setBodyColor}
                        lang={lang}
                        label={isDE ? 'Eigene Gehäusefarbe wählen' : 'Pick custom housing color'}
                        isCustomActive={
                          !BODY_SWATCHES.some((s) => s.color === bodyColor.toLowerCase())
                        }
                        variant="swatch"
                      />
                    </div>
                  </div>
                </div>

                {/* Progressive Disclosure: Advanced Geometry & Channel Parameters */}
                <div className="disclosure-box">
                  <button
                    type="button"
                    className="disclosure-trigger"
                    aria-expanded={showAdvancedParams}
                    onClick={() => setShowAdvancedParams((v) => !v)}
                  >
                    <span className="trigger-with-icon">
                      <SlidersHorizontal size={15} />
                      <span>
                        {isDE
                          ? 'Feineinstellungen (Kanäle, Wandstärke & Passung)'
                          : 'Advanced Parameters (Channels, Walls & Fit)'}
                      </span>
                    </span>
                    {showAdvancedParams ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>

                  {showAdvancedParams && (
                    <div className="disclosure-content">
                      {isModularActive ? (
                        <>
                          <label className="clean-checkbox">
                            <input
                              type="checkbox"
                              checked={modularConfig.autoNumbering}
                              onChange={(e) => {
                                const nextVal = e.target.checked;
                                setModularConfig({
                                  ...modularConfig,
                                  autoNumbering: nextVal,
                                });
                                if (nextVal) {
                                  triggerFocusOnce('numbering', 'numbering', () => {
                                    setViewMode('inspect');
                                  });
                                }
                              }}
                            />
                            <span>
                              {isDE
                                ? 'Reihenfolge-Zahlen (1, 2, 3…) innen im Boden einprägen'
                                : 'Emboss sequence numbers (1, 2, 3…) on inner floor'}
                            </span>
                          </label>

                          <label className="clean-checkbox">
                            <input
                              type="checkbox"
                              checked={modularConfig.interLetterChannels}
                              onChange={(e) => {
                                const nextVal = e.target.checked;
                                setModularConfig({
                                  ...modularConfig,
                                  interLetterChannels: nextVal,
                                });
                                if (nextVal) {
                                  triggerFocusOnce('channels', 'channels', () => {
                                    setViewMode('inspect');
                                  });
                                }
                              }}
                            />
                            <span>
                              {isDE
                                ? 'Automatische LED-Kanäle zwischen Buchstaben'
                                : 'Automatic internal LED tunnels between letters'}
                            </span>
                          </label>

                          <div className="grid-2">
                            <div className="field-group">
                              <div className="label-row">
                                <label className="field-label-sm">
                                  {isDE ? 'Kanalbreite' : 'Channel Width'}
                                </label>
                                <span className="subtle-meta">
                                  {modularConfig.channelWidthMm.toFixed(1)} mm
                                </span>
                              </div>
                              <input
                                type="range"
                                min={6}
                                max={18}
                                step={0.5}
                                value={modularConfig.channelWidthMm}
                                onPointerDown={() => {
                                  triggerFocusOnce('channels', 'channels', () => {
                                    setViewMode('inspect');
                                  });
                                }}
                                onChange={(e) =>
                                  setModularConfig({
                                    ...modularConfig,
                                    channelWidthMm: Number(e.target.value),
                                  })
                                }
                              />
                            </div>

                            <div className="field-group">
                              <div className="label-row">
                                <label className="field-label-sm">
                                  {isDE ? 'Kanalhöhe (Z)' : 'Channel Height (Z)'}
                                </label>
                                <span className="subtle-meta">
                                  {modularConfig.channelHeightMm.toFixed(0)} mm
                                </span>
                              </div>
                              <input
                                type="range"
                                min={8}
                                max={22}
                                step={1}
                                value={modularConfig.channelHeightMm}
                                onPointerDown={() => {
                                  triggerFocusOnce('channels', 'channels', () => {
                                    setViewMode('inspect');
                                  });
                                }}
                                onChange={(e) =>
                                  setModularConfig({
                                    ...modularConfig,
                                    channelHeightMm: Number(e.target.value),
                                  })
                                }
                              />
                            </div>
                          </div>

                          <div className="grid-2">
                            <div className="field-group">
                              <div className="label-row">
                                <label className="field-label-sm">
                                  {isDE ? 'Klebe-Überlappung' : 'Glue Pocket Overlap'}
                                </label>
                                <span className="subtle-meta">
                                  {modularConfig.overlapMm.toFixed(1)} mm
                                </span>
                              </div>
                              <input
                                type="range"
                                min={1.2}
                                max={5.0}
                                step={0.2}
                                value={modularConfig.overlapMm}
                                onPointerDown={() => {
                                  triggerFocusOnce('channels', 'channels', () => {
                                    setViewMode('inspect');
                                  });
                                }}
                                onChange={(e) =>
                                  setModularConfig({
                                    ...modularConfig,
                                    overlapMm: Number(e.target.value),
                                  })
                                }
                              />
                            </div>

                            <div className="field-group">
                              <div className="label-row">
                                <label className="field-label-sm">
                                  {isDE ? 'Schraubenkopf-Ø' : 'Screw Head Ø'}
                                </label>
                                <span className="subtle-meta">
                                  {modularConfig.wallMountScrewDiaMm.toFixed(1)} mm
                                </span>
                              </div>
                              <input
                                type="range"
                                min={6.5}
                                max={12.0}
                                step={0.5}
                                value={modularConfig.wallMountScrewDiaMm}
                                onPointerDown={() => {
                                  triggerFocusOnce('wallMounts', 'wallMounts', () => {
                                    if (viewMode === 'printBed') setViewMode('assembled');
                                  });
                                }}
                                onChange={(e) =>
                                  setModularConfig({
                                    ...modularConfig,
                                    wallMountScrewDiaMm: Number(e.target.value),
                                  })
                                }
                              />
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <label className="clean-checkbox">
                            <input
                              type="checkbox"
                              checked={params.ledHoleEnabled}
                              onChange={(e) => {
                                const nextVal = e.target.checked;
                                setParams({ ...params, ledHoleEnabled: nextVal });
                                if (nextVal) {
                                  triggerFocusOnce('cableEntry', 'cableEntry');
                                }
                              }}
                            />
                            <span>
                              {isDE
                                ? 'Kabelöffnung im Gehäuseboden hinzufügen'
                                : 'Add rear power cable hole'}
                            </span>
                          </label>
                        </>
                      )}

                      <div className="grid-2">
                        <div className="field-group">
                          <div className="label-row">
                            <label className="field-label-sm">
                              {isDE ? 'Gesamttiefe' : 'Total Depth'}
                            </label>
                            <span className="subtle-meta">{params.totalHeightMm} mm</span>
                          </div>
                          <input
                            type="range"
                            min={22}
                            max={80}
                            step={1}
                            value={params.totalHeightMm}
                            onChange={(e) =>
                              setParams({ ...params, totalHeightMm: Number(e.target.value) })
                            }
                          />
                        </div>

                        <div className="field-group">
                          <div className="label-row">
                            <label className="field-label-sm">
                              {isDE ? 'Stufenhöhe' : 'Ledge Height'}
                            </label>
                            <span className="subtle-meta">{params.ledgeHeightMm} mm</span>
                          </div>
                          <input
                            type="range"
                            min={12}
                            max={Math.max(16, params.totalHeightMm - 4)}
                            step={1}
                            value={params.ledgeHeightMm}
                            onChange={(e) =>
                              setParams({ ...params, ledgeHeightMm: Number(e.target.value) })
                            }
                          />
                        </div>
                      </div>

                      <div className="grid-2">
                        <div className="field-group">
                          <div className="label-row">
                            <label className="field-label-sm">
                              {isDE ? 'Außenwand' : 'Outer Wall'}
                            </label>
                            <span className="subtle-meta">{params.outerWallMm.toFixed(1)} mm</span>
                          </div>
                          <input
                            type="range"
                            min={3.0}
                            max={12}
                            step={0.2}
                            value={params.outerWallMm}
                            onPointerDown={() => triggerFocusOnce('wallCorner', 'wallCorner')}
                            onChange={(e) =>
                              setParams({ ...params, outerWallMm: Number(e.target.value) })
                            }
                          />
                        </div>

                        <div className="field-group">
                          <div className="label-row">
                            <label className="field-label-sm">
                              {isDE ? 'Deckel-Spaltmaß' : 'Cover Clearance'}
                            </label>
                            <span className="subtle-meta">{params.toleranceMm.toFixed(2)} mm</span>
                          </div>
                          <input
                            type="range"
                            min={0.05}
                            max={0.6}
                            step={0.05}
                            value={params.toleranceMm}
                            onPointerDown={() => triggerFocusOnce('ledgeFit', 'ledgeFit')}
                            onChange={(e) =>
                              setParams({ ...params, toleranceMm: Number(e.target.value) })
                            }
                          />
                        </div>
                      </div>

                      <div className="grid-2">
                        <div className="field-group">
                          <div className="label-row">
                            <label className="field-label-sm">
                              {isDE ? 'Deckelstärke' : 'Cover Thickness'}
                            </label>
                            <span className="subtle-meta">{params.coverPlateMm.toFixed(1)} mm</span>
                          </div>
                          <input
                            type="range"
                            min={0.2}
                            max={1.6}
                            step={0.1}
                            value={params.coverPlateMm}
                            onChange={(e) =>
                              setParams({ ...params, coverPlateMm: Number(e.target.value) })
                            }
                          />
                        </div>

                        <div className="field-group">
                          <div className="label-row">
                            <label className="field-label-sm">
                              {isDE ? 'Deckelfarbe (Vorschau)' : 'Cover Color (Preview)'}
                            </label>
                            <ColorWheelPicker
                              value={coverColor}
                              onChange={setCoverColor}
                              lang={lang}
                              label={isDE ? 'Deckelfarbe wählen' : 'Pick cover color'}
                              variant="pill"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="field-group">
                        <label className="field-label-sm">
                          {isDE ? 'Eckenform' : 'Corner Join Style'}
                        </label>
                        <select
                          className="clean-select"
                          value={params.joinType}
                          onChange={(e) =>
                            setParams({ ...params, joinType: e.target.value as JoinStyle })
                          }
                        >
                          <option value="round">
                            {isDE ? 'Abgerundet (Standard)' : 'Rounded (Default)'}
                          </option>
                          <option value="miter">{isDE ? 'Spitz zulaufend' : 'Mitered'}</option>
                          <option value="square">{isDE ? 'Abgeschrägt' : 'Beveled'}</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        className="secondary-btn-sm"
                        onClick={() => {
                          seenFocusKeysRef.current.clear();
                          setParams(INITIAL_MODULAR_LAMP_PARAMS);
                          setModularConfig(DEFAULT_MODULAR_CONFIG);
                          releaseSpotLock();
                        }}
                      >
                        <RotateCcw size={14} />
                        <span>
                          {isDE ? 'Auf Standardwerte zurücksetzen' : 'Reset to Default Values'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =========================================
             STEP 3: EXPORT (BATCH & INDIVIDUAL)
             ========================================= */}
          {step === 3 && (
            <div className="step-section">
              <header className="section-header">
                <h2>{isDE ? 'Druckfertiger Export' : 'Print-Ready Export'}</h2>
                <p>
                  {modularParts && modularParts.length > 0
                    ? isDE
                      ? `Alle ${modularParts.length} Buchstaben sind einzeln auf (0,0) zentriert und fertig mit Kanälen & Halterungen versehen.`
                      : `All ${modularParts.length} letters are centered at (0,0) at Z=0 with pre-cut LED channels & mounts.`
                    : isDE
                      ? 'Beide Bauteile liegen flach auf dem Druckbett und kommen ohne Stützstruktur aus.'
                      : 'Both parts lie flat at Z=0 and print cleanly without supports.'}
                </p>
              </header>

              <div className="control-stack">
                {/* Primary Complete Batch ZIP */}
                <div className="export-hero-card" data-tour="export-zip-hero">
                  <div className="export-hero-info">
                    <strong>
                      {modularParts && modularParts.length > 0
                        ? isDE
                          ? `Komplettes Lampen-Set (${modularParts.length * 2} STLs als .zip)`
                          : `Complete Lamp Set (${modularParts.length * 2} STLs as .zip)`
                        : isDE
                          ? 'Komplett-Paket (.zip)'
                          : 'Complete Sign Package (.zip)'}
                    </strong>
                    <span>
                      {modularParts && modularParts.length > 0
                        ? isDE
                          ? 'Geordnet in Ordner „Gehäuse“ & „Leucht-Deckel“ inkl. einfacher README-Anleitung'
                          : 'Organized into Housing & Diffuser Cover folders + step-by-step README guide'
                        : isDE
                          ? 'Gehäuse-STL, Leucht-Deckel-STL & einfache README-Anleitung'
                          : 'Housing STL, Diffuser Cover STL & step-by-step README guide'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="primary-cta-btn"
                    disabled={!signResult || signResult.bodyMesh.triangleCount === 0}
                    onClick={() => handleDownloadBatchZip('all')}
                  >
                    <Package size={18} />
                    <span>
                      {isDE ? 'Komplett-Paket herunterladen' : 'Download Complete .ZIP'}
                    </span>
                  </button>

                  {modularParts && modularParts.length > 0 && (
                    <div className="batch-sub-row">
                      <button
                        type="button"
                        className="secondary-pill-btn flex-1"
                        onClick={() => handleDownloadBatchZip('bodies')}
                      >
                        <Download size={14} />
                        <span>
                          {isDE
                            ? `Nur alle ${modularParts.length} Gehäuse (.zip)`
                            : `All ${modularParts.length} Housings (.zip)`}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="secondary-pill-btn flex-1"
                        onClick={() => handleDownloadBatchZip('covers')}
                      >
                        <Download size={14} />
                        <span>
                          {isDE
                            ? `Nur alle ${modularParts.length} Deckel (.zip)`
                            : `All ${modularParts.length} Covers (.zip)`}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Modular Individual Letter List OR Single-Piece Parts */}
                {modularParts && modularParts.length > 0 ? (
                  <div className="disclosure-box no-top-border" data-tour="export-part-list">
                    <button
                      type="button"
                      className="disclosure-trigger"
                      aria-expanded={showPartList}
                      onClick={() => setShowPartList((v) => !v)}
                    >
                      <span className="field-label">
                        {isDE
                          ? `Einzelne Buchstaben (${modularParts.length} Module)`
                          : `Individual Letters (${modularParts.length} Modules)`}
                      </span>
                      {showPartList ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>

                    {showPartList && (
                      <div className="modular-parts-list">
                        {modularParts.map((part) => {
                          const isFocused = focusedPartIndex === part.index;
                          return (
                            <div
                              key={part.index}
                              className={`part-row-card ${isFocused ? 'is-focused' : ''}`}
                            >
                              <div className="part-meta">
                                <div className="part-title-line">
                                  <strong>
                                    {isDE
                                      ? part.displayLabel
                                      : part.displayLabel.replace('Buchstabe', 'Letter')}
                                  </strong>
                                  {part.hasCableEntry && (
                                    <span className="micro-tag tag-green">
                                      {isDE ? 'Eingang' : 'Cable'}
                                    </span>
                                  )}
                                  {part.hasWallMount && (
                                    <span className="micro-tag tag-violet">
                                      {isDE ? 'Wandhalter' : 'Mount'}
                                    </span>
                                  )}
                                </div>
                                <span>
                                  {part.partBoundsMm.w.toFixed(0)} ×{' '}
                                  {part.partBoundsMm.h.toFixed(0)} ×{' '}
                                  {part.partBoundsMm.z.toFixed(0)} mm
                                </span>
                              </div>

                              <div className="part-actions">
                                <button
                                  type="button"
                                  className={`icon-pill-btn ${isFocused ? 'active' : ''}`}
                                  onClick={() => {
                                    const nextFocused = isFocused ? null : part.index;
                                    setStageTab('3d');
                                    setFocusedPartIndex(nextFocused);
                                    if (nextFocused !== null) {
                                      triggerDirectFocus('part', nextFocused);
                                    } else {
                                      releaseSpotLock();
                                    }
                                  }}
                                  title={
                                    isDE
                                      ? 'Diesen Buchstaben in 3D hervorheben'
                                      : 'Highlight this letter in 3D'
                                  }
                                >
                                  <Eye size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="secondary-pill-btn"
                                  onClick={() => handleDownloadPartBody(part)}
                                  title={`${part.displayLabel} ${isDE ? 'Gehäuse als STL laden' : 'Download Housing STL'}`}
                                >
                                  {isDE ? 'Gehäuse' : 'Housing'}
                                </button>
                                <button
                                  type="button"
                                  className="secondary-pill-btn"
                                  onClick={() => handleDownloadPartCover(part)}
                                  title={`${part.displayLabel} ${isDE ? 'Deckel als STL laden' : 'Download Cover STL'}`}
                                >
                                  {isDE ? 'Deckel' : 'Cover'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="field-group" data-tour="export-part-list">
                    <span className="field-label">
                      {isDE ? 'Einzelne Dateien' : 'Individual STL Files'}
                    </span>

                    <div className="part-row-card">
                      <div className="part-meta">
                        <strong>{isDE ? '1. Gehäuse' : '1. Housing'}</strong>
                        <span>
                          {bodyDim
                            ? `${bodyDim.w.toFixed(0)} × ${bodyDim.h.toFixed(0)} × ${bodyDim.z.toFixed(0)} mm`
                            : '—'}
                        </span>
                      </div>
                      <div className="part-actions">
                        <button
                          type="button"
                          className={`icon-pill-btn ${stageTab === '3d' && viewMode === 'bodyOnly' ? 'active' : ''
                            }`}
                          onClick={() => {
                            setStageTab('3d');
                            setViewMode(viewMode === 'bodyOnly' ? 'assembled' : 'bodyOnly');
                          }}
                          title={isDE ? 'Nur Gehäuse in 3D anzeigen' : 'Show Housing only in 3D'}
                        >
                          <Eye size={15} />
                        </button>
                        <button
                          type="button"
                          className="secondary-pill-btn"
                          disabled={!signResult || signResult.bodyMesh.triangleCount === 0}
                          onClick={handleDownloadBody}
                        >
                          <Download size={14} />
                          <span>STL</span>
                        </button>
                      </div>
                    </div>

                    <div className="part-row-card">
                      <div className="part-meta">
                        <strong>
                          {isDE ? '2. Leucht-Deckel (Diffusor)' : '2. Diffuser Cover'}
                        </strong>
                        <span>
                          {coverDim
                            ? `${coverDim.w.toFixed(0)} × ${coverDim.h.toFixed(0)} × ${coverDim.z.toFixed(0)} mm`
                            : '—'}
                        </span>
                      </div>
                      <div className="part-actions">
                        <button
                          type="button"
                          className={`icon-pill-btn ${stageTab === '3d' && viewMode === 'coverOnly' ? 'active' : ''
                            }`}
                          onClick={() => {
                            setStageTab('3d');
                            setViewMode(viewMode === 'coverOnly' ? 'assembled' : 'coverOnly');
                          }}
                          title={
                            isDE ? 'Nur Leucht-Deckel in 3D anzeigen' : 'Show Cover only in 3D'
                          }
                        >
                          <Eye size={15} />
                        </button>
                        <button
                          type="button"
                          className="secondary-pill-btn"
                          disabled={!signResult || signResult.coverMesh.triangleCount === 0}
                          onClick={handleDownloadCover}
                        >
                          <Download size={14} />
                          <span>STL</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Collapsible Print & Assembly Recommendations */}
                <div className="disclosure-box" data-tour="print-notes">
                  <button
                    type="button"
                    className="disclosure-trigger"
                    aria-expanded={showPrintNotes}
                    onClick={() => setShowPrintNotes((v) => !v)}
                  >
                    <span>
                      {isDE ? 'Druck- & Montagehinweise anzeigen' : 'Print & Assembly Tips'}
                    </span>
                    {showPrintNotes ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                  {showPrintNotes && (
                    <div className="disclosure-content prose-notes">
                      {isDE ? (
                        <ul>
                          <li>
                            <strong>Material-Tipp:</strong> PETG für die farbigen Gehäuse (besonders
                            UV- und formstabil auf der Fensterbank), PLA oder PETG in Kreideweiß für
                            die Leucht-Deckel.
                          </li>
                          <li>
                            <strong>Stützfrei drucken:</strong> Alle Teile liegen bereits flach auf
                            Z=0. Empfohlene Schichthöhe: 0,20 mm.
                          </li>
                          <li>
                            <strong>Einfaches Verkleben:</strong> Die Buchstaben rasten über
                            formschlüssige Taschen ineinander und tragen innen am Boden ihre
                            Positionsnummer. Mit etwas Sekundenkleber zusammenfügen.
                          </li>
                          <li>
                            <strong>Verkabeln &amp; Aufhängen:</strong> LED-Streifen durch die
                            1,5 mm erhöhten Kanäle legen, Deckel einklipsen — aufstellen oder an den
                            rückseitigen Schlüsselloch-Aufnahmen aufhängen.
                          </li>
                        </ul>
                      ) : (
                        <ul>
                          <li>
                            <strong>Filament Tip:</strong> Print housings in colored PETG or PLA, and
                            print the thin diffuser covers in matte white PLA/PETG.
                          </li>
                          <li>
                            <strong>Zero Supports Needed:</strong> Every STL lies flat at Z=0.
                            Recommended layer height: 0.20 mm.
                          </li>
                          <li>
                            <strong>Easy Gluing:</strong> Letters interlock via 0.15 mm clearance
                            pockets and carry floor numbers (1, 2, 3…). Bond with superglue.
                          </li>
                          <li>
                            <strong>Wiring &amp; Hanging:</strong> Thread a 5V USB COB LED strip
                            through the 1.5 mm elevated tunnels, snap covers on, and stand on a
                            shelf or hang via the rear keyhole mounts.
                          </li>
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Inline Error / Warnings */}
          {(errorMsg || vectorError) && (
            <div className="notice-banner is-error">
              <AlertCircle size={16} />
              <span>{errorMsg || vectorError}</span>
            </div>
          )}

          {signResult?.warnings.map((w, idx) => (
            <div key={idx} className="notice-banner is-warn">
              <AlertCircle size={16} />
              <span>{w}</span>
            </div>
          ))}
        </div>

        {/* Calm Bottom Step Navigation + Legal & Open-Source Bar */}
        <footer className="panel-footer">
          {step === 1 && (
            <div className="footer-row">
              <button type="button" className="primary-cta-btn" onClick={() => setStep(2)}>
                <span>{isDE ? 'Weiter zum Aufbau' : 'Continue to Structure'}</span>
                <ArrowRight size={17} />
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="footer-row split">
              <button type="button" className="ghost-nav-btn" onClick={() => setStep(1)}>
                <ArrowLeft size={16} />
                <span>{isDE ? 'Motiv' : 'Design'}</span>
              </button>
              <button type="button" className="primary-cta-btn" onClick={() => setStep(3)}>
                <span>{isDE ? 'Weiter zum Export' : 'Continue to Export'}</span>
                <ArrowRight size={17} />
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="footer-row split">
              <button type="button" className="ghost-nav-btn" onClick={() => setStep(2)}>
                <ArrowLeft size={16} />
                <span>{isDE ? 'Zurück' : 'Back'}</span>
              </button>
              <button
                type="button"
                className="quiet-pill-btn"
                onClick={() => {
                  setStageTab('3d');
                  setViewMode(viewMode === 'inspect' ? 'assembled' : 'inspect');
                }}
              >
                {viewMode === 'inspect'
                  ? isDE
                    ? 'Fertige Lampe zeigen'
                    : 'Show Assembled'
                  : isDE
                    ? 'Kanäle prüfen'
                    : 'Inspect Channels'}
              </button>
            </div>
          )}

          <div className="legal-footer-bar" aria-label={isDE ? 'Rechtliches & Open Source' : 'Legal & Open Source'}>
            <a href="#ratgeber">{isDE ? 'Ratgeber ↓' : 'Guide ↓'}</a>
            <span>·</span>
            <button type="button" onClick={handleNativeShare}>
              <Share2 size={11} />
              <span>
                {copiedShareLink
                  ? isDE
                    ? 'Link kopiert ✓'
                    : 'Link copied ✓'
                  : isDE
                    ? 'Teilen'
                    : 'Share'}
              </span>
            </button>
            <span>·</span>
            <button type="button" onClick={() => setLegalModalTab('impressum')}>
              {isDE ? 'Impressum' : 'Legal Notice'}
            </button>
            <span>·</span>
            <button type="button" onClick={() => setLegalModalTab('privacy')}>
              {isDE ? 'Datenschutz' : 'Privacy'}
            </button>
            <span>·</span>
            <button type="button" onClick={() => setLegalModalTab('licenses')}>
              {isDE ? 'Lizenzen' : 'Licenses'}
            </button>
            <span>·</span>
            <a href={SITE_CONFIG.githubRepoUrl} target="_blank" rel="noopener noreferrer">
              GitHub <ExternalLink size={11} />
            </a>
            <span>·</span>
            <button
              type="button"
              className="footer-support-link"
              onClick={() =>
                setPendingDownload({
                  fileLabel: null,
                  execute: () => { },
                })
              }
            >
              <Coffee size={11} />
              <span>{isDE ? 'Unterstützen' : 'Support'}</span>
            </button>
          </div>
        </footer>
      </aside>

      {/* Voluntary Support + 3-Second Countdown Download Modal */}
      <DownloadSupportModal
        isOpen={pendingDownload !== null}
        lang={lang}
        fileLabel={pendingDownload ? pendingDownload.fileLabel : null}
        requireCountdown={!hasCompletedFirstCountdown}
        onConfirmDownload={() => {
          if (pendingDownload?.fileLabel !== null) {
            setHasCompletedFirstCountdown(true);
          }
          pendingDownload?.execute();
        }}
        onClose={() => setPendingDownload(null)}
      />

      {/* Guide, Impressum (§ 5 DDG), GDPR Privacy & Font/MIT Licenses Modal */}
      <LegalModal
        isOpen={legalModalTab !== null}
        activeTab={legalModalTab ?? 'faq'}
        lang={lang}
        onSelectTab={(tab) => setLegalModalTab(tab)}
        onClose={() => setLegalModalTab(null)}
      />
      {/* First-Time Visitor 9-Step Spotlight Onboarding Tour (auto-hidden while Legal/Support modal is open) */}
      <GuidedTour
        isOpen={isTourOpen && legalModalTab === null && pendingDownload === null}
        lang={lang}
        currentStep={step}
        onSyncConfigStep={(targetStep) => setStep(targetStep)}
        onFinishOrExit={(resetToFirstStep) => {
          setIsTourOpen(false);
          if (resetToFirstStep) {
            setStep(1);
          }
        }}
      />
    </div>
  );
}
