"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import {
  CONSENT_CHANGE_EVENT,
  readConsent,
  serverConsent,
  subscribeConsent,
  type ConsentChoice,
} from "@/lib/consent/consent";
import { isInternalVisitor } from "@/lib/funnel/track";
import { META_PIXEL_ID, PIXEL_EVENTS, PIXEL_EVENTS_COOKIE, parsePixelEvents } from "@/lib/metaPixel/events";

// Meta Pixel, chargé UNIQUEMENT après « Accepter » sur le bandeau
// (ConsentBanner). Jamais pour un navigateur admin (cookie pb_internal).
//
// Pas de doublon :
// - le script n'est injecté qu'une fois (garde `window.fbq`) ;
// - le suivi automatique des changements d'URL de Meta est coupé
//   (disablePushState) : PageView part ici, une fois par chemin ;
// - CompleteRegistration / FirstProno viennent du cookie pb_px posé par le
//   serveur (lib/metaPixel/mark.ts), effacé dès sa lecture.
// Aucune donnée personnelle : pas d'advanced matching, autoConfig coupé
// (pas de collecte automatique des clics ni des métadonnées de page).

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

function loadPixel(): void {
  if (window.fbq) return;
  // Snippet officiel Meta, réécrit en TypeScript.
  const n = function (...args: unknown[]) {
    if (n.callMethod) n.callMethod.call(n, ...args);
    else n.queue.push(args);
  } as Fbq;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  n.disablePushState = true;
  window.fbq = n;
  if (!window._fbq) window._fbq = n;
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(script);

  n("set", "autoConfig", false, META_PIXEL_ID);
  n("consent", "grant");
  n("init", META_PIXEL_ID);
}

function deleteCookie(name: string): void {
  const expire = `${name}=; Max-Age=0; path=/`;
  document.cookie = expire;
  const root = window.location.hostname.split(".").slice(-2).join(".");
  document.cookie = `${expire}; domain=.${root}`;
}

function readPendingEvents(): string | null {
  const prefix = `${PIXEL_EVENTS_COOKIE}=`;
  const entry = document.cookie.split("; ").find((c) => c.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : null;
}

/** Envoie les événements notés par le serveur, puis les efface (une seule fois). */
function flushPendingEvents(): void {
  const raw = readPendingEvents();
  if (raw === null) return;
  deleteCookie(PIXEL_EVENTS_COOKIE);
  for (const event of parsePixelEvents(raw)) {
    if (PIXEL_EVENTS[event] === "standard") window.fbq?.("track", event);
    else window.fbq?.("trackCustom", event);
  }
}

export function MetaPixel() {
  const pathname = usePathname();
  const consent = useSyncExternalStore(subscribeConsent, readConsent, serverConsent);
  const lastTrackedPath = useRef<string | null>(null);

  useEffect(() => {
    const onChange = (e: Event) => {
      const choice = (e as CustomEvent<ConsentChoice>).detail;
      if (choice === "denied") {
        // Retrait : plus rien ne part, et les cookies de Meta sont effacés.
        window.fbq?.("consent", "revoke");
        for (const name of ["_fbp", "_fbc", PIXEL_EVENTS_COOKIE]) deleteCookie(name);
      } else {
        window.fbq?.("consent", "grant");
      }
    };
    window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
  }, []);

  useEffect(() => {
    if (consent !== "granted" || isInternalVisitor()) return;
    loadPixel();
    if (lastTrackedPath.current !== pathname) {
      lastTrackedPath.current = pathname;
      window.fbq?.("track", "PageView");
    }
    flushPendingEvents();
  }, [consent, pathname]);

  // Une server action sans changement de page (valider un prono) pose pb_px
  // sans relancer l'effet ci-dessus : on surveille le cookie tant que le
  // consentement est donné.
  useEffect(() => {
    if (consent !== "granted" || isInternalVisitor()) return;
    const store = (window as { cookieStore?: EventTarget }).cookieStore;
    if (store) {
      store.addEventListener("change", flushPendingEvents);
      return () => store.removeEventListener("change", flushPendingEvents);
    }
    const timer = window.setInterval(flushPendingEvents, 2000);
    return () => window.clearInterval(timer);
  }, [consent]);

  return null;
}
