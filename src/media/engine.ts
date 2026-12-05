import { mediaCache, preloadImage } from './cache';
import type { DipEdge, EdgeDef, StillRef, VideoEdge } from './types';

/**
 * MediaEngine — the double-buffered media stage.
 *
 * Layers (bottom → top): still A, still B, video A, video B, dip (black).
 *  - The current node's still is ALWAYS painted underneath.
 *  - A video is only made visible after its first frame has been composited, so a transition can
 *    never show a black or empty frame. The still underneath is identical to frame 0.
 *  - While the video plays, the destination still is swapped in underneath it; when the video ends
 *    (still showing its last frame) it fades out over ~180 ms onto that identical still.
 *  - Chained edges hold the last frame and start the next video in the other buffer on top.
 *  - Any failure (download, decode, autoplay refusal, stall) falls back to a short dip to dark onto
 *    the destination still, so navigation and booking always continue.
 */

export interface Els {
  stills: [HTMLImageElement, HTMLImageElement];
  videos: [HTMLVideoElement, HTMLVideoElement];
  dip: HTMLDivElement;
}

export type EdgeResult = 'played' | 'skipped' | 'fallback';

export interface MediaStatus {
  loading: boolean;
  progress: number; // 0..1 while waiting for a download
  playing: boolean;
  edgeId: string | null;
  skippable: boolean;
}

export interface LogEntry {
  t: number;
  edge: string;
  kind: EdgeDef['kind'];
  result: EdgeResult | 'started';
  ms: number;
  detail?: string;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function fade(el: HTMLElement, from: number, to: number, ms: number, easing = 'ease-in-out'): Promise<void> {
  el.getAnimations().forEach((a) => a.cancel());
  if (ms <= 0) {
    el.style.opacity = String(to);
    return Promise.resolve();
  }
  el.style.opacity = String(from);
  const anim = el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing, fill: 'forwards' });
  return anim.finished
    .catch(() => undefined)
    .then(() => {
      el.style.opacity = String(to);
      anim.cancel();
    });
}

class MediaEngine {
  private els: Els | null = null;
  private front = 0; // index of the visible still layer
  private stillSrc = '';
  private active = -1; // index of the video buffer currently visible (or -1)
  private z = 10;
  private skipFn: (() => void) | null = null;
  private status: MediaStatus = { loading: false, progress: 0, playing: false, edgeId: null, skippable: false };
  private listeners = new Set<(s: MediaStatus) => void>();
  readonly log: LogEntry[] = [];

  private attached = false;

  attach(els: Els) {
    this.els = els;
    if (this.attached) return;
    this.attached = true;
    els.stills.forEach((s, i) => {
      s.style.opacity = i === this.front ? '1' : '0';
      s.style.zIndex = i === this.front ? '1' : '2';
    });
    els.videos.forEach((v) => {
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
      v.style.opacity = '0';
    });
    els.dip.style.opacity = '0';
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.active >= 0 && this.status.playing) {
        const v = els.videos[this.active];
        if (v.paused && !v.ended) void v.play().catch(() => undefined);
      }
    });
  }

  subscribe(fn: (s: MediaStatus) => void) {
    this.listeners.add(fn);
    fn(this.status);
    return () => void this.listeners.delete(fn);
  }

  private setStatus(p: Partial<MediaStatus>) {
    this.status = { ...this.status, ...p };
    this.listeners.forEach((fn) => fn(this.status));
  }

  /** Current playback time of the visible transition video (for captions), in seconds. */
  activeTime(): number {
    if (!this.els || this.active < 0 || !this.status.playing) return -1;
    return this.els.videos[this.active].currentTime;
  }

  skip() {
    this.skipFn?.();
  }

  // ---------------------------------------------------------------- stills

  async showStill(still: StillRef, mode: 'instant' | 'crossfade' = 'instant', ms = 0) {
    const els = this.els!;
    const src = await preloadImage(still.src, still.fallback);
    if (src === this.stillSrc) return;
    const next = els.stills[1 - this.front];
    const cur = els.stills[this.front];
    next.src = src;
    try {
      await next.decode();
    } catch {
      /* already decoded through preloadImage */
    }
    next.style.zIndex = '2';
    await fade(next, 0, 1, mode === 'crossfade' ? ms : 0);
    cur.style.opacity = '0';
    cur.style.zIndex = '1';
    this.front = 1 - this.front;
    this.stillSrc = src;
  }

  /** Pre-assign a downloaded transition to an idle buffer so starting it needs no load. */
  warm(videoSrc: string) {
    const url = mediaCache.peek(videoSrc);
    if (!url || !this.els) return;
    const vs = this.els.videos;
    if (vs.some((v) => v.dataset.src === url)) return;
    const idle = vs.findIndex((_, i) => i !== this.active);
    this.assign(vs[idle], url);
  }

  private assign(v: HTMLVideoElement, url: string) {
    if (v.dataset.src !== url) {
      v.dataset.src = url;
      v.src = url;
    }
  }

  private pickBuffer(url: string | null): number {
    const vs = this.els!.videos;
    const idle = [0, 1].filter((i) => i !== this.active);
    const match = idle.find((i) => url && vs[i].dataset.src === url);
    return match ?? idle[0];
  }

  // ---------------------------------------------------------------- edges

  async runEdge(edge: EdgeDef, id: string, toStill: StillRef, opts: { rate?: number; holdAtEnd?: boolean } = {}): Promise<EdgeResult> {
    const t0 = performance.now();
    let result: EdgeResult;
    let detail: string | undefined;
    try {
      switch (edge.kind) {
        case 'video':
          [result, detail] = await this.runVideo(edge, id, toStill, opts.rate ?? 1, !!opts.holdAtEnd);
          break;
        case 'dip':
          await this.runDip(edge, toStill);
          result = 'played';
          break;
        case 'crossfade':
          await this.hideVideos(120);
          await this.showStill(toStill, 'crossfade', edge.durationMs);
          result = 'played';
          break;
        case 'ui':
        default:
          await this.hideVideos(120);
          await this.showStill(toStill, 'instant');
          result = 'played';
      }
    } catch (e) {
      detail = String((e as Error)?.message ?? e);
      await this.fallback(toStill);
      result = 'fallback';
    }
    this.log.unshift({ t: Date.now(), edge: id, kind: edge.kind, result, ms: Math.round(performance.now() - t0), detail });
    this.log.length = Math.min(this.log.length, 40);
    return result;
  }

  private async runDip(edge: DipEdge, toStill: StillRef) {
    const d = edge.durationMs;
    const decoded = preloadImage(toStill.src, toStill.fallback);
    await fade(this.els!.dip, 0, 1, d * 0.45, 'ease-in');
    await this.hideVideos(0);
    await decoded;
    await this.showStill(toStill, 'instant');
    await sleep(d * 0.1);
    await fade(this.els!.dip, 1, 0, d * 0.45, 'ease-out');
  }

  private async fallback(toStill: StillRef) {
    this.setStatus({ loading: false, playing: false, skippable: false });
    try {
      await this.runDip({ kind: 'dip', durationMs: 600, from: '', to: '' }, toStill);
    } catch {
      this.els!.dip.style.opacity = '0';
    }
  }

  private async hideVideos(ms: number) {
    const els = this.els!;
    await Promise.all(
      els.videos.map(async (v) => {
        if (v.style.opacity !== '0') await fade(v, Number(v.style.opacity) || 1, 0, ms);
        v.pause();
      }),
    );
    this.active = -1;
  }

  private firstFrame(v: HTMLVideoElement): Promise<void> {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        v.removeEventListener('timeupdate', onTime);
        ok ? resolve() : reject(new Error('no first frame within 4 s'));
      };
      const onTime = () => v.currentTime > 0 && finish(true);
      const timer = setTimeout(() => finish(false), 4000);
      if ('requestVideoFrameCallback' in v) {
        v.requestVideoFrameCallback(() => finish(true));
      }
      v.addEventListener('timeupdate', onTime);
    });
  }

  private waitEnd(v: HTMLVideoElement, e: VideoEdge, rate: number): Promise<'ended' | 'skipped' | 'error'> {
    return new Promise((resolve) => {
      let last = -1;
      let still = 0;
      const expected = (e.video.duration / rate) * 1000;
      const t0 = performance.now();
      const cleanup = () => {
        clearInterval(watch);
        v.removeEventListener('ended', onEnded);
        v.removeEventListener('error', onError);
        this.skipFn = null;
      };
      const onEnded = () => {
        cleanup();
        resolve('ended');
      };
      const onError = () => {
        cleanup();
        resolve('error');
      };
      this.skipFn = () => {
        cleanup();
        v.pause();
        resolve('skipped');
      };
      const watch = setInterval(() => {
        if (v.currentTime === last) still += 500;
        else still = 0;
        last = v.currentTime;
        if (v.paused && !v.ended && document.visibilityState === 'visible') void v.play().catch(() => undefined);
        if (v.ended) return onEnded();
        if (still >= 5000 || performance.now() - t0 > expected + 10_000) onError();
      }, 500);
      v.addEventListener('ended', onEnded);
      v.addEventListener('error', onError);
    });
  }

  private async runVideo(e: VideoEdge, id: string, toStill: StillRef, rate: number, holdAtEnd: boolean): Promise<[EdgeResult, string?]> {
    const els = this.els!;
    // Fast path: blob already downloaded -> call play() synchronously, inside the user's tap.
    let url = mediaCache.peek(e.video.src);
    let idx = this.pickBuffer(url);
    let v = els.videos[idx];
    let playing: Promise<void> | null = null;
    const start = (vid: HTMLVideoElement, u: string) => {
      this.assign(vid, u);
      vid.playbackRate = rate;
      if (vid.currentTime !== 0) vid.currentTime = 0;
      return vid.play();
    };
    this.setStatus({ edgeId: id, skippable: !!e.skippable, playing: false });
    if (url) {
      playing = start(v, url);
    } else {
      let shown = false;
      const timer = setTimeout(() => {
        shown = true;
        this.setStatus({ loading: true });
      }, 300);
      try {
        url = await mediaCache.ensure(e.video.src, (l, t) => shown && this.setStatus({ progress: t ? l / t : 0 }));
      } finally {
        clearTimeout(timer);
        this.setStatus({ loading: false, progress: 0 });
      }
      idx = this.pickBuffer(url);
      v = els.videos[idx];
      playing = start(v, url);
    }
    // preload the destination still while the video spins up
    const decoded = preloadImage(toStill.src, toStill.fallback);
    await playing; // NotAllowedError / decode errors throw -> fallback
    await this.firstFrame(v);

    // reveal on top of everything that is currently showing
    v.style.zIndex = String(++this.z);
    const prev = this.active;
    this.active = idx;
    this.setStatus({ playing: true });
    await fade(v, 0, 1, e.startBlendMs ?? 0, 'ease-out');
    if (prev >= 0 && prev !== idx) {
      els.videos[prev].style.opacity = '0';
      els.videos[prev].pause();
    }
    // destination still goes in underneath the (opaque) video
    await decoded;
    await this.showStill(toStill, 'instant');

    const end = await this.waitEnd(v, e, rate);
    this.setStatus({ playing: false, skippable: false });
    if (end === 'error') {
      await fade(v, 1, 0, 300);
      v.pause();
      this.active = -1;
      return ['fallback', 'playback stalled or errored'];
    }
    if (holdAtEnd && end === 'ended') return ['played'];
    await fade(v, 1, 0, end === 'skipped' ? 340 : (e.endBlendMs ?? 180), 'ease-in-out');
    v.pause();
    this.active = -1;
    return [end === 'skipped' ? 'skipped' : 'played'];
  }
}

export const engine = new MediaEngine();
