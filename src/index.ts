import type { Env, PerfilRow, ResenaRow } from './types';
import { ensureBootstrapped, getConfigGlobal } from './lib/bootstrap';
import { generateQrSvg } from './lib/qr';
import { htmlResponse, jsonResponse, SECURITY_HEADERS, withSecurityHeaders } from './lib/security';
import { buildVCard } from './lib/utils';
import { handleServeR2Media, handleSubmitComplaint, handleSubmitReview } from './api/public';
import { renderExpiredPauseHtml, renderPublicProfileHtml, renderSharePromoOgHtml } from './ssr/publicPage';

function getPublicOrigin(request: Request, env: Env): string {
  const reqUrl = new URL(request.url);
  if (reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1') return reqUrl.origin;
  return (env.PUBLIC_SITE_URL || reqUrl.origin).replace(/\/+$/, '');
}

function getPanelUrl(env: Env): string {
  return (env.CLIENT_PANEL_URL || env.PANEL_URL || 'https://digitalcardclient.waltermediastudio.com').replace(/\/+$/, '');
}

async function serveAsset(request: Request, env: Env, assetPath: string): Promise<Response> {
  if (!env.ASSETS) return new Response('Static assets binding not available.', { status: 404, headers: SECURITY_HEADERS });
  const url = new URL(request.url);
  url.pathname = assetPath;
  const res = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET' }));
  return withSecurityHeaders(res);
}

function renderShareOgSvg(): Response {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="gold" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#b8860b"/>
      <stop offset="50%" stop-color="#fcf6ba"/>
      <stop offset="100%" stop-color="#aa771c"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="#000000"/>
  <rect x="44" y="44" width="1112" height="542" rx="32" fill="none" stroke="url(#gold)" stroke-width="6"/>
  <text x="600" y="210" font-family="Montserrat, system-ui, sans-serif" font-size="86" font-weight="900" text-anchor="middle" fill="url(#gold)">Prueba gratis</text>
  <text x="600" y="340" font-family="system-ui, sans-serif" font-size="52" font-weight="700" text-anchor="middle" fill="#ffffff">Digital Card</text>
  <text x="600" y="430" font-family="system-ui, sans-serif" font-size="52" font-weight="700" text-anchor="middle" fill="#f3d479">Página Web Express</text>
</svg>`;
  return new Response(svg, {
    status: 200,
    headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
  });
}

async function lookupPerfilBySlug(db: D1Database, rawSegment: string): Promise<PerfilRow | null> {
  const seg = decodeURIComponent(rawSegment).trim().toLowerCase();
  if (!seg) return null;
  let row = await db.prepare('SELECT * FROM perfiles WHERE slug_final = ? LIMIT 1').bind(seg).first<PerfilRow>();
  if (!row && !seg.endsWith('.com')) {
    row = await db.prepare('SELECT * FROM perfiles WHERE slug_final = ? LIMIT 1').bind(`${seg}.com`).first<PerfilRow>();
  }
  return row || null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const rawPath = url.pathname.replace(/\/+$/, '') || '/';
    const pathname = rawPath.toLowerCase();
    const method = request.method.toUpperCase();
    const isRead = method === 'GET' || method === 'HEAD';

    try {
      if ((pathname.startsWith('/css/') || pathname.startsWith('/js/') || pathname === '/favicon.ico') && isRead) {
        return serveAsset(request, env, rawPath);
      }

      if (pathname === '/health' && isRead) {
        return jsonResponse({ ok: true, service: 'Walter Media Studio Public White-Label Worker' });
      }

      if (pathname === '/' && isRead) {
        return Response.redirect(getPanelUrl(env), 302);
      }

      if (pathname === '/compartir-og.svg' && isRead) {
        return renderShareOgSvg();
      }

      if (pathname === '/compartir' && isRead) {
        const panelUrl = getPanelUrl(env);
        const pwBase = (env.PAGINAWEB_BASE_URL || panelUrl).replace(/\/+$/, '');
        return htmlResponse(
          renderSharePromoOgHtml({
            origin: getPublicOrigin(request, env),
            digitalCardUrl: `${panelUrl}/`,
            paginaWebUrl: `${pwBase}/paginaweb`,
          }),
          200,
          'public, max-age=300'
        );
      }

      if (pathname.startsWith('/media/') && isRead) {
        return handleServeR2Media(rawPath.slice('/media/'.length), env);
      }

      // Public Review & Complaint endpoints (supports slugs with dots like payasito.com & www.payasito.com)
      const revMatch = pathname.match(/^\/api\/public\/profile\/([^/]+)\/review$/);
      if (revMatch && method === 'POST') return handleSubmitReview(revMatch[1], request, env);

      const compMatch = pathname.match(/^\/api\/public\/profile\/([^/]+)\/complaint$/);
      if (compMatch && method === 'POST') return handleSubmitComplaint(compMatch[1], request, env);

      // QR SVG endpoint (used as OG fallback image)
      const qrMatch = pathname.match(/^\/([^/]+)\/qr\.svg$/);
      if (qrMatch && isRead) {
        const origin = getPublicOrigin(request, env);
        const svg = generateQrSvg(`${origin}/${decodeURIComponent(qrMatch[1])}`, 1024);
        return new Response(svg, {
          status: 200,
          headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
        });
      }

      // vCard (.vcf) download + anonymous descargas_vcard counter increment
      const vcardMatch = pathname.match(/^\/([^/]+)\/vcard\.vcf$/);
      if (vcardMatch && isRead) {
        await ensureBootstrapped(env);
        const perfil = await lookupPerfilBySlug(env.digital, vcardMatch[1]);
        if (!perfil || perfil.estado_perfil !== 'activo') return new Response('Not Found', { status: 404 });

        if (method === 'GET') {
          await env.digital
            .prepare('UPDATE perfiles SET descargas_vcard = descargas_vcard + 1 WHERE id = ?')
            .bind(perfil.id)
            .run();
        }

        const origin = getPublicOrigin(request, env);
        const vcf = buildVCard(perfil, `${origin}/${perfil.slug_final}`);
        return new Response(method === 'HEAD' ? null : vcf, {
          status: 200,
          headers: {
            'Content-Type': 'text/vcard; charset=utf-8',
            'Content-Disposition': `attachment; filename="${perfil.slug_final}.vcf"`,
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      // Clean public profile route: /payasito.com (Digital Card) or /www.payasito.com (Página Web Express)
      const slugMatch = pathname.match(/^\/([a-z0-9.-]+)$/);
      if (slugMatch && isRead) {
        await ensureBootstrapped(env);
        const perfil = await lookupPerfilBySlug(env.digital, slugMatch[1]);
        if (!perfil || perfil.estado_perfil === 'respaldo_oculto') {
          return new Response('Perfil no encontrado', { status: 404, headers: SECURITY_HEADERS });
        }

        const config = await getConfigGlobal(env);
        const origin = getPublicOrigin(request, env);
        const publicUrl = `${origin}/${perfil.slug_final}`;
        const nowIso = new Date().toISOString();
        const isExpired = perfil.es_cuenta_admin !== 1 && Boolean(perfil.fecha_vencimiento && perfil.fecha_vencimiento < nowIso);

        if (perfil.estado_perfil === 'pausado' || isExpired) {
          if (isExpired && perfil.estado_perfil === 'activo') {
            await env.digital
              .prepare("UPDATE perfiles SET estado_perfil = 'pausado', fecha_pausa_o_baja = COALESCE(fecha_pausa_o_baja, ?), updated_at = ? WHERE id = ?")
              .bind(nowIso, nowIso, perfil.id)
              .run();
          }
          return htmlResponse(renderExpiredPauseHtml(perfil, config, publicUrl), 200, 'no-store');
        }

        // Increment anonymous visits counter
        await env.digital.prepare('UPDATE perfiles SET visitas = visitas + 1 WHERE id = ?').bind(perfil.id).run();

        const [reviewsRes, agg] = await Promise.all([
          env.digital
            .prepare('SELECT * FROM resenas WHERE perfil_id = ? ORDER BY fecha DESC LIMIT 30')
            .bind(perfil.id)
            .all<ResenaRow>(),
          env.digital
            .prepare('SELECT COUNT(*) as total, COALESCE(AVG(calificacion), 0) as avg_rating FROM resenas WHERE perfil_id = ?')
            .bind(perfil.id)
            .first<{ total: number; avg_rating: number }>(),
        ]);

        return htmlResponse(
          renderPublicProfileHtml({
            perfil,
            reviews: reviewsRes.results || [],
            avgRating: Number((agg?.avg_rating || 0).toFixed(1)),
            totalReviews: agg?.total || 0,
            origin,
            panelUrl: getPanelUrl(env),
            config,
          }),
          200,
          'no-store'
        );
      }

      return jsonResponse({ error: 'Página no encontrada' }, 404);
    } catch (err) {
      console.error('Public Worker error:', err);
      return jsonResponse({ error: 'Error interno en la vista pública.' }, 500);
    }
  },
};
