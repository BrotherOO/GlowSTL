export interface Point2D {
  x: number;
  y: number;
}

/**
 * A 2D shape region consisting of one outer boundary contour
 * and zero or more inner hole contours.
 */
export interface PolygonRegion {
  outer: Point2D[];
  holes: Point2D[][];
}

export type InputMode = 'text' | 'svg' | 'image';

export type JoinStyle = 'round' | 'miter' | 'square';

export type ViewMode =
  | 'assembled'
  | 'inspect'
  | 'exploded'
  | 'bodyOnly'
  | 'coverOnly'
  | 'printBed';

export type BridgeMode = 'none' | 'silhouettePlate';

export type ImageFillMode = 'filledLightbox' | 'solidSilhouette' | 'cutout';

export type CableEntryMode = 'left' | 'right' | 'back' | 'custom' | 'none';

export type ChamberTunnelPlacement = 'ring' | 'perimeter' | 'center';

export type WallMountStyle = 'enclosed' | 'open';

export type SingleCableEntryMode = 'none' | 'autoBack' | 'custom';

export type CustomCableExitStyle = 'backHole' | 'sideSlot';

export interface CustomCableExit {
  style: CustomCableExitStyle;
  x: number;
  y: number;
  sizeMm: number;
}

export interface CustomTunnelPoint {
  x: number;
  y: number;
  widthMm: number;
}

export type PlacementMode = 'cableBack' | 'cableSide' | 'customTunnel' | null;

export interface ModularConfig {
  /** Enable modular per-letter interlocking construction */
  enabled: boolean;
  /** Align bottom of every letter to a common shelf line so the lamp stands flat */
  alignBottom: boolean;
  /** Overlap depth in mm between adjacent letter outer walls for glue joints */
  overlapMm: number;
  /** Clearance gap in mm on the boolean-subtracted glue pocket */
  glueClearanceMm: number;
  /** Automatically cut internal LED strip channels between all adjacent letters */
  interLetterChannels: boolean;
  /** Target width of LED channels in mm (auto-clamped on narrow joints to preserve glue area) */
  channelWidthMm: number;
  /** Height of LED channels in Z (mm) */
  channelHeightMm: number;
  /** Z-offset from back wall (Z=0) so back plate stays unbroken (1.5 mm as in video) */
  channelBottomOffsetMm: number;
  /** Power cable entry placement */
  cableEntry: CableEntryMode;
  /** Add recessed keyhole wall-mount hangers on back of outer (and center on long) letters */
  wallMountEnabled: boolean;
  /** Screw head pocket diameter in mm for wall mounts */
  wallMountScrewDiaMm: number;
  /** Emboss subtle sequence numbers (1, 2, 3...) on inner floor so parts never get mixed up */
  autoNumbering: boolean;
  /** Recessed keyhole pocket inner floor clearance style */
  wallMountStyle?: WallMountStyle;
  /** Optional interactive 3D custom cable exit when cableEntry === 'custom' */
  customCableExit?: CustomCableExit | null;
}

export const DEFAULT_MODULAR_CONFIG: ModularConfig = {
  enabled: true,
  alignBottom: true,
  overlapMm: 2.6,
  glueClearanceMm: 0.15,
  interLetterChannels: true,
  channelWidthMm: 12.0,
  channelHeightMm: 15.0,
  channelBottomOffsetMm: 1.5,
  cableEntry: 'left',
  wallMountEnabled: true,
  wallMountScrewDiaMm: 9.0,
  wallMountStyle: 'enclosed',
  autoNumbering: true,
  customCableExit: null,
};

export interface SignParams {
  /** Target height of the input shape in mm (default 150 mm) */
  targetHeightMm: number;
  /** Outward wall thickness on outer contours (default 8.0 mm from tutorial) */
  outerWallMm: number;
  /** Wall thickness around interior holes (default 1.2 mm from tutorial) */
  holeWallMm: number;
  /** Inward shelf/ledge width where the cover rests (default 1.2 mm from tutorial) */
  shelfWidthMm: number;
  /** Total height of the body walls (default 50.0 mm from tutorial) */
  totalHeightMm: number;
  /** Height of the body bottom plate (default 1.0 mm from tutorial) */
  baseThicknessMm: number;
  /** Height of the cover resting ledge from Z=0 (default 30.0 mm from tutorial) */
  ledgeHeightMm: number;
  /** Thickness of the translucent cover diffuser face (default 0.4 mm from tutorial) */
  coverPlateMm: number;
  /** Radial fit clearance / tolerance between cover and body walls (default 0.3 mm from tutorial) */
  toleranceMm: number;
  /** Corner join style for offsets */
  joinType: JoinStyle;
  /** Place cover flat at Z=0 for direct 3D printing (no supports needed) */
  coverPrintFlat: boolean;
  /** Optional connector mode for single-piece signs */
  bridgeMode: BridgeMode;
  /** Height of base bar if bridgeMode === 'baseBar' (mm) */
  bridgeBarHeightMm: number;
  /** Optional LED cable cutout slot on the back/bottom (single-piece mode) */
  ledHoleEnabled: boolean;
  /** LED cable slot diameter in mm */
  ledHoleDiameterMm: number;
  /** Automatically cut internal LED strip tunnels through interior walls separating chambers */
  interChamberTunnels?: boolean;
  /** Z-height of inter-chamber LED tunnels in mm (default 12 mm for 10 mm WS2812B strips) */
  chamberTunnelHeightMm?: number;
  /** Horizontal width of inter-chamber LED tunnels along walls in mm */
  chamberTunnelWidthMm?: number;
  /** Z-offset above bottom plate (default 1.5 mm) so back face remains intact */
  chamberTunnelBottomOffsetMm?: number;
  /** Skip narrow chambers/pockets narrower than this width in mm (default 10 mm) */
  chamberMinWidthMm?: number;
  /** Place inter-chamber tunnels along the outer perimeter wall or centered */
  chamberTunnelPlacement?: ChamberTunnelPlacement;
  /** Power cable entry mode for single-piece SVG / Image signs */
  cableEntryMode?: SingleCableEntryMode;
  /** User-placed custom cable exit coordinates in CAD XY (mm) */
  customCableExit?: CustomCableExit | null;
  /** Additional user-clicked custom inter-chamber wall tunnel positions */
  customTunnels?: CustomTunnelPoint[];
}

export const DEFAULT_SIGN_PARAMS: SignParams = {
  targetHeightMm: 150,
  outerWallMm: 8.0,
  holeWallMm: 1.2,
  shelfWidthMm: 1.2,
  totalHeightMm: 50.0,
  baseThicknessMm: 1.0,
  ledgeHeightMm: 30.0,
  coverPlateMm: 0.4,
  toleranceMm: 0.3,
  joinType: 'round',
  coverPrintFlat: true,
  bridgeMode: 'none',
  bridgeBarHeightMm: 8.0,
  ledHoleEnabled: false,
  ledHoleDiameterMm: 6.0,
  interChamberTunnels: true,
  chamberTunnelHeightMm: 12.0,
  chamberTunnelWidthMm: 10.0,
  chamberTunnelBottomOffsetMm: 1.5,
  chamberMinWidthMm: 10.0,
  chamberTunnelPlacement: 'ring',
  cableEntryMode: 'none',
  customCableExit: null,
  customTunnels: [],
};

export interface TriangleMesh {
  /** Flat array of vertex positions [x0, y0, z0, x1, y1, z1, ...] */
  positions: Float32Array;
  /** Flat array of per-vertex normals matching positions length */
  normals: Float32Array;
  /** Number of triangles */
  triangleCount: number;
  /** Axis-aligned bounding box in mm */
  bounds: {
    minX: number;
    minY: number;
    minZ: number;
    maxX: number;
    maxY: number;
    maxZ: number;
  };
}

export interface SignLandmarks {
  cableEntry?: {
    x: number;
    y: number;
    z: number;
    side: CableEntryMode;
  };
  wallMounts?: {
    x: number;
    y: number;
    z: number;
  }[];
  firstChannel?: {
    x: number;
    y: number;
    z: number;
  };
  firstNumber?: {
    x: number;
    y: number;
    z: number;
  };
  bottomLineY?: number;
}

export interface CameraFocusRequest {
  id: number;
  /** Target look-at point in CAD coordinates [x, y, z] (mm) */
  target: [number, number, number];
  /** Camera position offset [dx, dy, dz] from target in Three.js world coordinates (mm) */
  worldOffset: [number, number, number];
  /** Optional CAD [x, y, z] points to highlight with a subtle 3D pulse ring */
  highlightPoints?: [number, number, number][];
}

export interface SignGeometryDebug {
  /** Normalized original input contours (mm) */
  inputRegions: PolygonRegion[];
  /** Body outer footprint (mm) */
  bodyOuterRegions: PolygonRegion[];
  /** Body full-height wall regions (mm) */
  bodyWallRegions: PolygonRegion[];
  /** Body inner shelf regions (mm) */
  bodyShelfRegions: PolygonRegion[];
  /** Cover diffuser plate regions (mm) */
  coverPlateRegions: PolygonRegion[];
  /** Cover side rim regions (mm) */
  coverRimRegions: PolygonRegion[];
  /** Optional LED cable tunnel & entry regions (mm) */
  channelRegions?: PolygonRegion[];
  /** Optional wall-mount hanger regions (mm) */
  wallMountRegions?: PolygonRegion[];
  /** Exact 3D coordinates of generated features for smooth camera auto-focus */
  landmarks?: SignLandmarks;
  /** Summary of inter-chamber LED tunnel routing */
  chamberStats?: {
    totalChambers: number;
    eligibleChambers: number;
    connectedChambers: number;
    skippedNarrowChambers: number;
    tunnelCount: number;
  };
}

export interface ModularLetterPart {
  /** 1-based sequence index from left to right */
  index: number;
  /** Character string (e.g. 'D', 'a') */
  char: string;
  /** Ordered, filesystem-safe slug (e.g. '01_D', '03_E1') */
  fileSlug: string;
  /** Human-readable UI label (e.g. '01 · D', '03 · E (1)') */
  displayLabel: string;
  /** True if this letter character appears multiple times in the name */
  isDuplicateChar: boolean;
  /** True if a recessed wall-mount hanger was placed in this letter */
  hasWallMount: boolean;
  /** True if the external power cable entry was cut into this letter */
  hasCableEntry: boolean;
  /** Centered at (0, 0) on Z=0 for direct individual 3D printing */
  bodyMeshCentered: TriangleMesh;
  /** Centered at (0, 0) on Z=0 for direct individual 3D printing */
  coverMeshCentered: TriangleMesh;
  /** Positioned at its exact world location in the assembled lamp */
  bodyMeshWorld: TriangleMesh;
  /** Positioned at its exact world location in the assembled lamp */
  coverMeshWorld: TriangleMesh;
  /** Outer dimensions of this single printable letter body in mm */
  partBoundsMm: {
    w: number;
    h: number;
    z: number;
  };
}

export interface GeneratedSignResult {
  bodyMesh: TriangleMesh;
  coverMesh: TriangleMesh;
  debug: SignGeometryDebug;
  warnings: string[];
  /** Populated when modular per-letter mode is active */
  modularParts?: ModularLetterPart[];
}

export interface TextConfig {
  text: string;
  letterSpacingMm: number;
  lineHeightMultiplier: number;
}

export interface ImageTraceConfig {
  fillMode: ImageFillMode;
  inkBoldMm: number;
  threshold: number;
  invert: boolean;
  blurRadius: number;
  simplifyTolerance: number;
  smoothingPasses: number;
  minAreaPx: number;
}

export const DEFAULT_IMAGE_TRACE_CONFIG: ImageTraceConfig = {
  fillMode: 'filledLightbox',
  inkBoldMm: 0,
  threshold: 128,
  invert: false,
  blurRadius: 1,
  simplifyTolerance: 1.2,
  smoothingPasses: 1,
  minAreaPx: 25,
};

export interface SvgConfig {
  curveSegments: number;
  invertFill: boolean;
}
