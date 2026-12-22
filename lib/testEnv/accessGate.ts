import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

// Accès à la version de test : lien secret `?cle=…`, retenu dans un cookie.
// Sans lui, page neutre (401). Aucun compte Vercel n'est demandé.
const COOKIE = "pb_test_acces";
const PARAM = "cle";
const THIRTY_DAYS = 30 * 24 * 60 * 60;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function same(a: string, b: string): boolean {
  const x = Buffer.from(sha256(a));
  const y = Buffer.from(sha256(b));
  return timingSafeEqual(x, y);
}

const CLOSED_PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Accès réservé</title></head><body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px"><main><h1 style="font-size:20px">Accès réservé</h1><p>Ouvre le lien complet qui t'a été transmis.</p></main></body></html>`;

/** null = accès accordé, la requête continue. */
export function testAccessGate(request: NextRequest): NextResponse | null {
  const key = process.env.TEST_ACCESS_KEY;
  const provided = request.nextUrl.searchParams.get(PARAM);

  if (key && provided && same(provided, key)) {
    const target = request.nextUrl.clone();
    target.searchParams.delete(PARAM);
    const response = NextResponse.redirect(target);
    response.cookies.set(COOKIE, sha256(key), {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "lax",
      maxAge: THIRTY_DAYS,
      path: "/",
    });
    return response;
  }

  const cookie = request.cookies.get(COOKIE)?.value;
  // Clé non configurée : tout reste fermé.
  if (key && cookie && same(cookie, sha256(key))) return null;

  return new NextResponse(CLOSED_PAGE, {
    status: 401,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
  });
}
