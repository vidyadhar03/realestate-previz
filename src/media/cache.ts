/**
 * Video blob cache.
 *
 * Transition videos are fetched whole and played from object URLs. This is more reliable than
 * `preload="auto"` (ignored by iOS Safari) and gives an exact "ready" signal: once a blob is in the
 * cache, playback can never stall mid-transition. Requests are de-duplicated, retried once, and the
 * cache is LRU-bounded by bytes.
 */

type Progress = (loaded: number, total: number) => void;

interface Entry {
  url: string;
  bytes: number;
  used: number;
}

const LIMIT_BYTES = 60 * 1024 * 1024;
const TIMEOUT_MS = 45_000;

class MediaCache {
  private ready = new Map<string, Entry>();
  private inflight = new Map<string, Promise<string>>();
  private listeners = new Map<string, Set<Progress>>();
  private queue: string[] = [];
  private queueRunning = false;
  failures = 0;

  /** Synchronous lookup: object URL if fully downloaded. */
  peek(src: string): string | null {
    const e = this.ready.get(src);
    if (e) e.used = performance.now();
    return e?.url ?? null;
  }

  /** High priority: start (or join) the download now. */
  ensure(src: string, onProgress?: Progress): Promise<string> {
    const hit = this.peek(src);
    if (hit) return Promise.resolve(hit);
    if (onProgress) {
      if (!this.listeners.has(src)) this.listeners.set(src, new Set());
      this.listeners.get(src)!.add(onProgress);
    }
    let p = this.inflight.get(src);
    if (!p) {
      p = this.fetchWithRetry(src).finally(() => {
        this.inflight.delete(src);
        this.listeners.delete(src);
      });
      this.inflight.set(src, p);
    }
    return p;
  }

  /** Low priority: download one after another in the background. */
  prefetch(srcs: string[]) {
    for (const s of srcs) if (!this.ready.has(s) && !this.queue.includes(s)) this.queue.push(s);
    void this.drain();
  }

  private async drain() {
    if (this.queueRunning) return;
    this.queueRunning = true;
    while (this.queue.length) {
      const s = this.queue.shift()!;
      try {
        await this.ensure(s);
      } catch {
        /* background prefetch failures are retried on demand */
      }
    }
    this.queueRunning = false;
  }

  private async fetchWithRetry(src: string): Promise<string> {
    try {
      return await this.fetchOnce(src);
    } catch (e) {
      this.failures++;
      await new Promise((r) => setTimeout(r, 600));
      return this.fetchOnce(src);
    }
  }

  private async fetchOnce(src: string): Promise<string> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(src, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${src}`);
      const total = Number(res.headers.get('content-length')) || 0;
      let blob: Blob;
      if (res.body && total) {
        const reader = res.body.getReader();
        const chunks: BlobPart[] = [];
        let loaded = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value as BlobPart);
          loaded += value.byteLength;
          this.listeners.get(src)?.forEach((fn) => fn(loaded, total));
        }
        blob = new Blob(chunks, { type: 'video/mp4' });
      } else {
        blob = await res.blob();
      }
      if (!blob.size) throw new Error(`empty response for ${src}`);
      const url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'video/mp4' }));
      this.ready.set(src, { url, bytes: blob.size, used: performance.now() });
      this.evict(src);
      return url;
    } finally {
      clearTimeout(timer);
    }
  }

  private evict(keep: string) {
    let total = 0;
    for (const e of this.ready.values()) total += e.bytes;
    if (total <= LIMIT_BYTES) return;
    const lru = [...this.ready.entries()].filter(([k]) => k !== keep).sort((a, b) => a[1].used - b[1].used);
    for (const [k, e] of lru) {
      if (total <= LIMIT_BYTES) break;
      this.ready.delete(k);
      total -= e.bytes;
      // revoke later so a buffer still showing the blob is not cut off
      setTimeout(() => URL.revokeObjectURL(e.url), 30_000);
    }
  }
}

export const mediaCache = new MediaCache();

/** Decoded-image cache for stills (so swapping a still never shows a partial paint). */
const imageCache = new Map<string, Promise<string>>();

export function preloadImage(src: string, fallback?: string): Promise<string> {
  let p = imageCache.get(src);
  if (!p) {
    p = decodeImage(src).catch(() => (fallback ? decodeImage(fallback) : Promise.reject(new Error(`still failed: ${src}`))));
    imageCache.set(src, p);
    p.catch(() => imageCache.delete(src));
  }
  return p;
}

function decodeImage(src: string): Promise<string> {
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  return img.decode().then(() => src);
}
