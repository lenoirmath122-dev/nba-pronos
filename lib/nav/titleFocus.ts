// Clavier : après un lien du panneau Profil, le focus va sur le titre de la page
// ouverte (sinon il revient sur l'onglet « Profil », tout en bas).

let target: string | null = null;

export function requestTitleFocus(href: string): void {
  target = href;
}

/** À appeler quand l'adresse change. Attend le `h1` (la page peut encore
 *  charger), 3 s au plus. Renvoie l'annulation. */
export function focusRequestedTitle(url: string): (() => void) | undefined {
  if (target !== url) return undefined;
  target = null;
  let tries = 0;
  const timer = window.setInterval(() => {
    const title = document.querySelector<HTMLElement>("h1");
    tries += 1;
    if (!title && tries < 30) return;
    window.clearInterval(timer);
    if (!title) return;
    title.setAttribute("tabindex", "-1");
    title.focus();
  }, 100);
  return () => window.clearInterval(timer);
}
