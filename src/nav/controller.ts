import { useBooking } from '../booking/bookingStore';
import { isAvailable } from '../booking/pricing';
import { mediaCache, preloadImage } from '../media/cache';
import { engine } from '../media/engine';
import { loadManifest } from '../media/manifest';
import type { NodeId, RouteStep } from '../media/types';
import { useNav, type Overlay } from './navStore';
import { findAction, missingRequirement, preloadList, routeTarget } from './routes';

/**
 * Orchestrates navigation: user actions -> manifest routes -> media engine, plus browser history.
 * The state machine is: booting -> idle <-> transitioning. Every action is ignored unless idle,
 * so double taps or taps during playback can never start a second transition.
 */

interface HistState {
  tgh: true;
  node: NodeId;
  overlay: Overlay;
  depth: number;
}

let depth = 0;
let booted = false;

export async function boot(setId: string | null) {
  if (booted) return;
  booted = true;
  try {
    const m = await loadManifest(setId);
    const node = m.initialNode;
    await engine.showStill(m.nodes[node].still);
    useNav.setState({ manifest: m, node, status: 'idle', error: null });
    history.replaceState({ tgh: true, node, overlay: null, depth: 0 } satisfies HistState, '');
    window.addEventListener('popstate', onPopState);
    arrive(node);
  } catch (e) {
    useNav.setState({ error: String((e as Error).message ?? e) });
  }
}

/** Called whenever a node becomes active: preload the likely next transitions and stills. */
function arrive(node: NodeId) {
  const m = useNav.getState().manifest!;
  const list = preloadList(m, node);
  if (list.length) {
    void mediaCache.ensure(list[0]).then(() => engine.warm(list[0]), () => undefined);
    mediaCache.prefetch(list.slice(1));
  }
  for (const a of m.nodes[node].actions) {
    const to = routeTarget(m, node, a.route);
    if (to !== node) void preloadImage(m.nodes[to].still.src, m.nodes[to].still.fallback).catch(() => undefined);
  }
}

function bookingFacts() {
  const b = useBooking.getState();
  return {
    floor: b.floor,
    roomSlot: b.roomSlot,
    roomAvailable: b.floor != null && !!b.roomSlot && isAvailable(b.floor, b.roomSlot),
  };
}

export function canPerform(actionId: string): boolean {
  const { manifest, node, status } = useNav.getState();
  if (!manifest || status !== 'idle') return false;
  const a = findAction(manifest, node, actionId);
  return !!a && !missingRequirement(a, bookingFacts());
}

/** Start an action from the current node. Must be called synchronously from the tap handler. */
export function perform(actionId: string): boolean {
  const { manifest, node } = useNav.getState();
  if (!canPerform(actionId)) return false;
  const a = findAction(manifest!, node, actionId)!;
  if (!a.route.length) return false;
  void runRoute(a.route, 'push');
  return true;
}

export function goBack() {
  const s = useNav.getState();
  if (s.status !== 'idle') return;
  if ((history.state as HistState | null)?.tgh && depth > 0) history.back();
  else if (s.overlay) closeOverlayNow();
  else runBack();
}

function runBack() {
  const { manifest, node } = useNav.getState();
  const back = manifest?.nodes[node].back;
  if (back?.route.length) void runRoute(back.route, 'none');
}

function onPopState(ev: PopStateEvent) {
  const s = useNav.getState();
  depth = Math.max(0, depth - 1);
  if (s.status !== 'idle') {
    // ignore back gestures during a transition: restore the entry we just left
    history.pushState({ tgh: true, node: s.node, overlay: s.overlay, depth: ++depth } satisfies HistState, '');
    return;
  }
  if (s.overlay) {
    closeOverlayNow((ev.state as HistState | null)?.overlay ?? null);
    return;
  }
  runBack();
}

export function openOverlay(o: Exclude<Overlay, null>) {
  const s = useNav.getState();
  if (s.status !== 'idle') return;
  useNav.setState({ overlay: o });
  history.pushState({ tgh: true, node: s.node, overlay: o, depth: ++depth } satisfies HistState, '');
}

/** Replace the current overlay without adding history (e.g. summary -> confirmation). */
export function swapOverlay(o: Overlay) {
  useNav.setState({ overlay: o });
  const s = useNav.getState();
  history.replaceState({ tgh: true, node: s.node, overlay: o, depth } satisfies HistState, '');
}

export function closeOverlay() {
  if ((history.state as HistState | null)?.overlay && depth > 0) history.back();
  else closeOverlayNow();
}

function closeOverlayNow(to: Overlay = null) {
  useNav.setState({ overlay: to });
}

export function skipTransition() {
  engine.skip();
}

async function runRoute(steps: RouteStep[], hist: 'push' | 'none') {
  const st = useNav.getState();
  const m = st.manifest!;
  const from = st.node;
  const finalNode = routeTarget(m, from, steps);
  useNav.setState({ status: 'transitioning', routeTo: finalNode, overlay: null });
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const edge = m.edges[step.edge];
    const next = steps[i + 1] ? m.edges[steps[i + 1].edge] : null;
    useNav.setState({ activeEdge: step.edge });
    // NB: the first runEdge call happens synchronously inside the user's tap (autoplay policies)
    await engine.runEdge(edge, step.edge, m.nodes[edge.to].still, {
      rate: step.playbackRate,
      holdAtEnd: next?.kind === 'video',
    });
    useNav.setState({ node: edge.to, previous: useNav.getState().node });
  }
  useNav.setState({ status: 'idle', activeEdge: null, routeTo: null });
  if (hist === 'push' && finalNode !== from) {
    history.pushState({ tgh: true, node: finalNode, overlay: null, depth: ++depth } satisfies HistState, '');
  } else {
    history.replaceState({ tgh: true, node: finalNode, overlay: null, depth } satisfies HistState, '');
  }
  arrive(finalNode);
}

/** Reset after a confirmed booking: back to the master view with a fresh booking. */
export function startOver() {
  if (!perform('startOver')) return;
  setTimeout(() => useBooking.getState().reset(), 500);
}
