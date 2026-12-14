"use client";

import { useEffect, useRef } from "react";

// Animation Lottie décorative (bonnet, neige), jouée en SVG par lottie-light
// (sans expressions, donc sans eval : compatible avec la CSP du site). Le
// lecteur est chargé par import dynamique, seulement quand la popup s'ouvre.
// prefers-reduced-motion : image fixe pour `staticFrame`, rien du tout si null.

type Props = {
  src: string;
  className?: string;
  /** Image affichée si l'utilisateur réduit les animations ; null = ne rien montrer. */
  staticFrame: number | null;
  /** Première image à jouer en boucle (certains fichiers démarrent tard). */
  startFrame?: number;
};

export function LottieLayer({ src, className, staticFrame, startFrame }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced && staticFrame === null) return;
    let destroy: (() => void) | undefined;
    let cancelled = false;
    void import("lottie-web/build/player/lottie_light").then((mod) => {
      if (cancelled) return;
      const lottie = mod.default;
      const anim = lottie.loadAnimation({
        container: el,
        renderer: "svg",
        loop: true,
        autoplay: !reduced,
        path: src,
        rendererSettings: { preserveAspectRatio: "xMidYMid slice" },
      });
      if (reduced && staticFrame !== null) {
        anim.addEventListener("DOMLoaded", () => anim.goToAndStop(staticFrame, true));
      } else if (startFrame) {
        anim.addEventListener("DOMLoaded", () => anim.playSegments([startFrame, anim.totalFrames], true));
      }
      destroy = () => anim.destroy();
    }).catch(() => {
      // Décor seulement : en cas d'échec, la popup reste complète.
    });
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [src, staticFrame, startFrame]);

  return <div ref={ref} className={className} aria-hidden="true" />;
}
