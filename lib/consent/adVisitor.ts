import { UTM_COOKIE, parseUtmCookie, utmFromSearch } from "@/lib/funnel/events";

// Le pixel Meta ne sert qu'à mesurer nos publicités : la question du
// consentement n'est donc posée qu'aux visiteurs venus d'une publicité, sur
// l'écran d'accueil (components/tour/GuestWelcome.tsx). Les autres n'ont ni
// question, ni pixel.
//
// Reconnus à `utm_medium` et non à `fbclid` : Instagram et Facebook ajoutent
// `fbclid` à tous les liens, y compris ceux de la bio ou d'un message.

const PAID_MEDIUMS: readonly string[] = ["paid", "paid_social", "paid-social", "cpc", "ads"];

/** Le lien de la page l'emporte sur le cookie pb_utm (source gardée 30 jours). */
export function isAdVisit(search: string, utmCookie: string | null | undefined): boolean {
  const medium = (utmFromSearch(search) ?? parseUtmCookie(utmCookie)).medium;
  return medium !== null && PAID_MEDIUMS.includes(medium);
}

export function isAdVisitor(): boolean {
  try {
    const cookie = document.cookie.split("; ").find((c) => c.startsWith(`${UTM_COOKIE}=`));
    return isAdVisit(window.location.search, cookie?.slice(UTM_COOKIE.length + 1));
  } catch {
    return false;
  }
}
