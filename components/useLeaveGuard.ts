"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

/** The part of the browser's Navigation API used here. */
interface TraverseEvent extends Event {
  navigationType: string;
  destination: { key: string };
}
interface BrowserNavigation extends EventTarget {
  traverseTo: (key: string) => { committed: Promise<unknown>; finished: Promise<unknown> };
}
const browserNavigation = () => (window as unknown as { navigation?: BrowserNavigation }).navigation;

/**
 * Holds a page back while something isn't saved. Links and the back button wait
 * for an answer (`isAsking`, then `leave` or `stay`); closing or reloading the
 * tab shows the browser's own question, the only one it allows.
 */
export function useLeaveGuard(isUnsaved: () => boolean) {
  const router = useRouter();
  const [isAsking, setIsAsking] = useState(false);
  const go = useRef<(() => void) | null>(null);
  const isLeaving = useRef(false);
  const check = useRef(isUnsaved);
  check.current = isUnsaved;

  useEffect(() => {
    const isHeld = () => !isLeaving.current && check.current();
    function hold(event: Event, next: () => void) {
      event.preventDefault();
      go.current = next;
      setIsAsking(true);
    }

    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      // Another site or another tab: the browser asks, or this page stays open.
      if (!link?.href || link.target === "_blank" || link.hasAttribute("download") || link.origin !== location.origin) return;
      const { pathname, search, hash } = link;
      if (pathname === location.pathname || !isHeld()) return;
      event.stopPropagation();
      hold(event, () => router.push(pathname + search + hash));
    }

    function onNavigate(event: Event) {
      const { navigationType, destination, cancelable } = event as TraverseEvent;
      if (navigationType !== "traverse" || !cancelable || !isHeld()) return;
      hold(event, () => {
        const { committed, finished } = browserNavigation()!.traverseTo(destination.key);
        for (const step of [committed, finished]) step.catch(() => {});
      });
    }

    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (isHeld()) event.preventDefault();
    }

    const navigation = browserNavigation();
    // Before the link's own handling.
    document.addEventListener("click", onClick, { capture: true });
    navigation?.addEventListener("navigate", onNavigate);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("click", onClick, { capture: true });
      navigation?.removeEventListener("navigate", onNavigate);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [router]);

  const stay = useCallback(() => {
    go.current = null;
    setIsAsking(false);
  }, []);
  const leave = useCallback(() => {
    isLeaving.current = true;
    setIsAsking(false);
    go.current?.();
  }, []);
  return { isAsking, stay, leave };
}
