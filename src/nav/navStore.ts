import { create } from 'zustand';
import type { EdgeId, Manifest, NodeId } from '../media/types';

/** Navigation state: where the camera is, and whether a transition is running. Never persisted. */
export type Overlay = null | 'dates' | 'summary' | 'confirmation';

export interface NavState {
  manifest: Manifest | null;
  node: NodeId;
  previous: NodeId | null;
  status: 'booting' | 'idle' | 'transitioning';
  activeEdge: EdgeId | null;
  routeTo: NodeId | null; // final node of the running route
  overlay: Overlay;
  error: string | null;
}

export const useNav = create<NavState>()(() => ({
  manifest: null,
  node: '',
  previous: null,
  status: 'booting',
  activeEdge: null,
  routeTo: null,
  overlay: null,
  error: null,
}));
