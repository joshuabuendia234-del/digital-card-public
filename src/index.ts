import { handlePublicApi } from "./api/public";
import { applySecurityHeaders, htmlResponse } from "./lib/security";
import { logStructured, nowIso, safeJsonParse } from "./lib/utils";
import { renderDirectoryHtml } from "./ssr/directoryPage";
import { renderPausedOrSuspendedPage, renderPublicProfileHtml } from "./ssr/publicPage";

async function loadPrivacyAndCourtesy(env: Env): Promise<{ privacyText: string; courtesyUrl: string }> {
  const rows = await env.digital
    .prepare("SELECT key, value FROM platform_settings WHERE key IN ('legal_texts_json','default_courtesy_code')")
    .all<{ key: string; value: string }>();
  const map: Record<string, string> = {};
  for (const r of rows.results || []) map[r.key] = r.value;
  const lt = safeJsonParse<Record<string, string>>(map.legal_texts_json, {});
  const code = map.default_courtesy_code || "CORTESIA-2X1-MES";
  return {
    privacyText:
      lt.privacy_lfpdppp ||
      "Aviso de Privacidad (LFPDPPP de México): DIGITAL CARD protege tus datos conforme a la LFPDPPP, no publica tu colonia y emplea un hash criptográfico SHA-256 irreversible con bloqueo de 120 días tras baja.",
    courtesyUrl: `${env.CLIENT_PANEL_URL}/cortesia/${encodeURIComponent(code)}`,
  };
}

async function serveProfileBySlug(
  env: Env,
  ctx: ExecutionContext,
  slug: string,
  canonicalUrl: string
): Promise<Response> {
  const row = await env.digital
    .prepare(
      `SELECT p.*, u.legal_full_name
       FROM profiles p
       JOIN users u ON u.id = p.user_id
       WHERE p.slug = ? AND p.profile_type IN ('virtual', 'web') AND COALESCE(p.tipo_perfil,'interno') = 'interno'
       LIMIT 1`
    )
    .bind(slug)
    .first<Record<string, unknown>>();

  if (!row) {
    return applySecurityHeaders(new Response("Perfil no encontrado.", { status: 404 }));
  }

  const now = nowIso();
  const isExpired = row.expires_at ? String(row.expires_at) < now : false;
  const effectiveStatus = row.status === "suspended" ? "suspended" : isExpired || row.status === "paused" ? "paused" : "active";
  const displayName = String(row.public_alias || row.legal_full_name || "Perfil");

  if (effectiveStatus !== "active") {
    return htmlResponse(renderPausedOrSuspendedPage(effectiveStatus, displayName, env.CLIENT_PANEL_URL), 200, "no-store");
  }

  const profileId = String(row.id);

  ctx.waitUntil(
    env.digital
      .prepare(
        "INSERT INTO profile_metrics (profile_id, visits, updated_at) VALUES (?, 1, ?) ON CONFLICT(profile_id) DO UPDATE SET visits = visits + 1, updated_at = excluded.updated_at"
      )
      .bind(profileId, now)
      .run()
  );

  const [mediaRes, metricsRow, reviewSummary, meta] = await Promise.all([
    env.digital
      .prepare("SELECT * FROM profile_media WHERE profile_id = ? AND is_deleted = 0 ORDER BY sort_order ASC, created_at ASC")
      .bind(profileId)
      .all<Record<string, unknown>>(),
    env.digital
      .prepare("SELECT visits, vcard_downloads FROM profile_metrics WHERE profile_id = ?")
      .bind(profileId)
      .first<{ visits: number; vcard_downloads: number }>(),
    env.digital
      .prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(rating * vote_weight), 0) AS wsum, COALESCE(SUM(vote_weight), 0) AS wtot FROM reviews WHERE profile_id = ?")
      .bind(profileId)
      .first<{ cnt: number; wsum: number; wtot: number }>(),
    loadPrivacyAndCourtesy(env),
  ]);

  const avg = reviewSummary && reviewSummary.wtot > 0 ? reviewSummary.wsum / reviewSummary.wtot : 0;

  const html = renderPublicProfileHtml({
    profile: row,
    ownerLegalName: String(row.legal_full_name || ""),
    media: mediaRes.results || [],
    metrics: {
      visits: (metricsRow?.visits || 0) + 1,
      vcard_downloads: metricsRow?.vcard_downloads || 0,
    },
    ratingAvg: avg,
    ratingCount: reviewSummary?.cnt || 0,
    privacyNoticeText: meta.privacyText,
    courtesyUrl: meta.courtesyUrl,
    canonicalUrl,
  });

  return htmlResponse(html, 200, "public, max-age=15");
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // 1. Raíz '/' -> redirige a la portada de conversión/registro del Panel del Cliente
      if (path === "/" || path === "") {
        return Response.redirect(env.CLIENT_PANEL_URL, 302);
      }

      // 2. Recursos estáticos CSS / JS
      if (path.startsWith("/css/") || path.startsWith("/js/") || path === "/favicon.ico") {
        const asset = await env.ASSETS.fetch(request);
        return applySecurityHeaders(asset);
      }

      // 3. Multimedia desde R2 (env.card)
      if (path.startsWith("/media/")) {
        const key = decodeURIComponent(path.slice("/media/".length));
        if (!key || key.includes("..") || key.startsWith("backups/")) {
          return applySecurityHeaders(new Response("Not Found", { status: 404 }));
        }
        const obj = await env.card.get(key);
        if (!obj) return applySecurityHeaders(new Response("Not Found", { status: 404 }));
        const headers = new Headers();
        obj.writeHttpMetadata(headers);
        headers.set("ETag", obj.httpEtag);
        headers.set("Cache-Control", "public, max-age=31536000, immutable");
        return applySecurityHeaders(new Response(obj.body, { status: 200, headers }));
      }

      // 4. API Pública (/api/directorio y /api/public/*)
      if (path === "/api/directorio" || path.startsWith("/api/public/")) {
        return handlePublicApi(request, env, url);
      }

      // 5. Módulo Independiente de Directorio Público (/directorio)
      if (path === "/directorio" || path === "/directorio/") {
        const meta = await loadPrivacyAndCourtesy(env);
        return htmlResponse(
          renderDirectoryHtml({
            panelUrl: env.CLIENT_PANEL_URL,
            privacyNoticeText: meta.privacyText,
          }),
          200,
          "public, max-age=30"
        );
      }

      // 6. Ruta limpia de perfil público (/{slug} — Enlace y QR)
      const slugMatch = path.match(/^\/([a-z0-9][a-z0-9-]{0,79})\/?$/i);
      if (slugMatch) {
        const slug = slugMatch[1].toLowerCase();
        const canonical = `${env.PUBLIC_SITE_URL}/${encodeURIComponent(slug)}`;
        return serveProfileBySlug(env, ctx, slug, canonical);
      }

      return applySecurityHeaders(new Response("Página no encontrada.", { status: 404 }));
    } catch (err) {
      logStructured("error", "Unhandled error in public worker", {
        path,
        error: err instanceof Error ? err.message : String(err),
      });
      return applySecurityHeaders(new Response("Error temporal en el servidor perimetral.", { status: 500 }));
    }
  },
} satisfies ExportedHandler<Env>;
