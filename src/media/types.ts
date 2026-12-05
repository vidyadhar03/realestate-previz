/** Media manifest schema (one manifest per asset set; every set shares the same node / edge IDs). */

export type NodeId = string;
export type EdgeId = string;
export type Slot = 'A' | 'B' | 'C' | 'D';
export type Pt = [number, number]; // normalised to the media frame: 0..1, origin top-left

export interface StillRef {
  src: string;
  fallback?: string;
  width: number;
  height: number;
  bytes?: number;
  sourceFile?: string;
}

export interface VideoRef {
  src: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  duration: number;
  bytes: number;
  sha256?: string;
  derivedFrom?: string;
  op?: string;
}

export interface RouteStep {
  edge: EdgeId;
  playbackRate?: number;
}

export type Requirement = 'floor' | 'room';

export interface ActionDef {
  id: string;
  label: string;
  route: RouteStep[];
  requires?: Requirement[];
}

export type ScreenKind = 'exterior' | 'floorSelect' | 'corridor' | 'suite';

export interface FloorHotspot {
  floor: number;
  polygon: Pt[];
  centroid: Pt;
  anchorRight: Pt;
  anchorLeft: Pt;
  yRange: [number, number];
  visibleFraction?: number;
}

export interface FloorHotspots {
  kind: 'floors';
  matte?: string;
  items: FloorHotspot[];
}

export interface DoorHotspot {
  slot: Slot;
  visible: boolean;
  polygon?: Pt[];
  centroid?: Pt;
  plaque?: Pt;
  bbox?: [number, number, number, number];
  direction?: 'behind' | 'offscreen';
  distance_m?: number | null;
}

export interface DoorHotspots {
  kind: 'doors';
  items: DoorHotspot[];
}

export type Hotspots = FloorHotspots | DoorHotspots;

export interface NodeDef {
  screen: ScreenKind;
  view?: string;
  title: string;
  still: StillRef;
  hotspots: Hotspots | null;
  actions: ActionDef[];
  back: { route: RouteStep[] } | null;
}

export interface Caption {
  text: string;
  sub?: string;
  fromS: number;
  toS: number;
}

interface EdgeBase {
  from: NodeId;
  to: NodeId;
  note?: string;
}
export interface VideoEdge extends EdgeBase {
  kind: 'video';
  video: VideoRef;
  startBlendMs?: number;
  endBlendMs?: number;
  skippable?: boolean;
  caption?: Caption;
  continuity?: { startSsim: number; endSsim: number };
}
export interface UiEdge extends EdgeBase {
  kind: 'ui';
}
export interface DipEdge extends EdgeBase {
  kind: 'dip';
  durationMs: number;
}
export interface CrossfadeEdge extends EdgeBase {
  kind: 'crossfade';
  durationMs: number;
}
export type EdgeDef = VideoEdge | UiEdge | DipEdge | CrossfadeEdge;

export interface Manifest {
  schemaVersion: number;
  assetSet: { id: string; label: string; description?: string; frame: { width: number; height: number } };
  basePath: string;
  initialNode: NodeId;
  nodes: Record<NodeId, NodeDef>;
  edges: Record<EdgeId, EdgeDef>;
  preload: Record<NodeId, EdgeId[]>;
}

export interface AssetSetIndex {
  default: string;
  sets: { id: string; label: string; manifest: string }[];
}
