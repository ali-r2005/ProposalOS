"use client";

import { useEffect, type RefObject } from "react";
import { http } from "@/lib/utils/http";

/** How often time is counted. */
const TICK_MS = 1000;
/** How often totals are sent while the page stays open. */
const FLUSH_MS = 15_000;
/** Without scroll/mouse/keyboard/touch for this long, the reader counts as away. */
const IDLE_MS = 60_000;
/** A throttled or suspended timer never adds more than this per tick. */
const MAX_TICK_MS = 5_000;
const VISITOR_KEY = "proposalos:visitor";
const ACTIVITY_EVENTS = ["scroll", "wheel", "mousemove", "keydown", "touchstart", "pointerdown"] as const;

/** Anonymous id kept in this browser, to tell repeat visits apart. */
function visitorId(): string | undefined {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return undefined; // Storage blocked (private mode…): visits stay anonymous.
  }
}

/** Slides in page order, keyed `<sectionId>#<occurrence>` like lib/present/slides.ts. */
function slideKeys(doc: Document): Map<Element, { index: number; key: string }> {
  const seen = new Map<string, number>();
  const slides = new Map<Element, { index: number; key: string }>();
  doc.querySelectorAll(".slide-wrapper").forEach((el, index) => {
    const sectionId = el.getAttribute("data-section") || `slide-${index + 1}`;
    const occurrence = (seen.get(sectionId) ?? 0) + 1;
    seen.set(sectionId, occurrence);
    slides.set(el, { index, key: `${sectionId}#${occurrence}` });
  });
  return slides;
}

/** Starts measuring once the proposal document is loaded; returns the cleanup. */
function track(iframe: HTMLIFrameElement, proposalId: string, query: string): () => void {
  const win = iframe.contentWindow as (Window & typeof globalThis) | null;
  const doc = iframe.contentDocument;
  if (!win || !doc) return () => {};

  const slides = slideKeys(doc);
  const totals = { openMs: 0, activeMs: 0, maxSlide: -1, slides: {} as Record<string, number> };
  const onScreen = new Set<string>();
  let viewId: string | null = null;
  let dirty = false;
  let lastActivity = performance.now();
  let lastTick = performance.now();

  const markActive = () => {
    lastActivity = performance.now();
  };
  const targets: EventTarget[] = [win, window];
  for (const target of targets) {
    for (const name of ACTIVITY_EVENTS) target.addEventListener(name, markActive, { passive: true });
  }

  // A slide counts as read while at least half of it, or half of the screen, shows it.
  const observer = new win.IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const slide = slides.get(entry.target);
        if (!slide) continue;
        const viewport = entry.rootBounds?.height ?? win.innerHeight;
        const shown = entry.intersectionRatio >= 0.5 || entry.intersectionRect.height >= viewport / 2;
        if (shown) {
          onScreen.add(slide.key);
          totals.maxSlide = Math.max(totals.maxSlide, slide.index);
        } else {
          onScreen.delete(slide.key);
        }
      }
    },
    { threshold: [0, 0.25, 0.5, 0.75, 1] }
  );
  slides.forEach((_, el) => observer.observe(el));

  function tick() {
    const now = performance.now();
    const delta = Math.min(now - lastTick, MAX_TICK_MS);
    lastTick = now;
    if (document.visibilityState !== "visible") return;
    totals.openMs += delta;
    if (now - lastActivity < IDLE_MS) {
      totals.activeMs += delta;
      for (const key of onScreen) totals.slides[key] = (totals.slides[key] ?? 0) + delta;
    }
    dirty = true;
  }

  function flush() {
    if (!viewId || !dirty) return;
    dirty = false;
    const url = `/api/proposals/${proposalId}/views/${viewId}?${query}`;
    const body = JSON.stringify({
      openMs: Math.round(totals.openMs),
      activeMs: Math.round(totals.activeMs),
      maxSlide: totals.maxSlide,
      slides: Object.fromEntries(Object.entries(totals.slides).map(([k, ms]) => [k, Math.round(ms)])),
    });
    // sendBeacon still delivers while the tab is closing.
    const sent = navigator.sendBeacon?.(url, new Blob([body], { type: "application/json" }));
    if (!sent) http.post(url, body).catch(() => (dirty = true));
  }

  const onHide = () => {
    tick();
    flush();
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") onHide();
    else lastTick = performance.now(); // Hidden time is never counted.
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onHide);
  const ticker = window.setInterval(tick, TICK_MS);
  const flusher = window.setInterval(flush, FLUSH_MS);

  let stopped = false;
  http
    .post<{ viewId: string }>(`/api/proposals/${proposalId}/views?${query}`, {
      visitorId: visitorId(),
      slideCount: slides.size,
      viewportWidth: window.innerWidth,
    })
    .then(({ data }) => {
      viewId = data.viewId;
      if (stopped) flush();
    })
    .catch(() => {
      // Tracking must never get in the way of reading the proposal.
    });

  return () => {
    stopped = true;
    tick();
    flush();
    window.clearInterval(ticker);
    window.clearInterval(flusher);
    observer.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", onHide);
    for (const target of targets) {
      for (const name of ACTIVITY_EVENTS) target.removeEventListener(name, markActive);
    }
  };
}

/**
 * Measures how a share link is read: visible time, active time, furthest
 * slide, and active time per slide. Works for any template: it only relies on
 * the engine's `.slide-wrapper[data-section]` markup. Same-origin iframe only.
 */
export function useProposalViewTracker(
  iframeRef: RefObject<HTMLIFrameElement | null>,
  proposalId: string,
  query: string,
  enabled: boolean
): void {
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe || !enabled) return;

    let stop: (() => void) | undefined;
    const start = () => {
      stop?.();
      try {
        stop = track(iframe, proposalId, query);
      } catch {
        stop = undefined; // e.g. the document is not readable: skip tracking.
      }
    };
    iframe.addEventListener("load", start);
    const doc = iframe.contentDocument;
    if (doc?.readyState === "complete" && doc.querySelector(".slide-wrapper")) start();

    return () => {
      iframe.removeEventListener("load", start);
      stop?.();
    };
  }, [iframeRef, proposalId, query, enabled]);
}
