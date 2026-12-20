import { handlePublicApi } from "./api/public";
import { applySecurityHeaders, htmlResponse } from "./lib/security";
import { logStructured, nowIso, safeJsonParse } from "./lib/utils";
import { renderDirectoryHtml } from "./ssr/directoryPage";
import { renderPausedOrSuspendedPage, renderPublicProfileHtml } from "./ssr/publicPage";

async function loadPrivacyAndCourtesy(env: Env): Promise<{ privacyText: string; courtesyUrl: string; fallbackBannerKey: string }> {
  const rows = await env.digital
    .prepare("SELECT key, value FROM platform_settings WHERE key IN ('legal_texts_json','default_courtesy_code','fallback_banner_key')")
    .all<{ key: string; value: string }>();
  const map: Record<string, string> = {};
  for (const r of rows.results || []) map[r.key] = r.value;
  const lt = safeJsonParse<Record<string, string>>(map.legal_texts_json, {});
  const code = map.default_courtesy_code || "CORTESIA-2X1-MES";
  return {
    privacyText:
      lt.privacy_lfpdppp ||
      "Aviso de Privacidad (LFPDPPP de México): DIGITAL CARD emplea un hash criptográfico SHA-256 anónimo e irreversible con retención y bloqueo de 120 días tras baja para prevenir abusos en reseñas y denuncias.",
    courtesyUrl: `${env.CLIENT_PANEL_URL}/cortesia/${encodeURIComponent(code)}`,
    fallbackBannerKey: map.fallback_banner_key || "",
  };
}

async function serveProfileByQuery(
  env: Env,
  ctx: ExecutionContext,
  whereSql: string,
  bindVal: string,
  fromNfc: boolean,
  canonicalUrl: string,
  keychainToken?: string
): Promise<Response> {
  const row = await env.digital
    .prepare(
      `SELECT p.*, u.legal_full_name
       FROM profiles p
       JOIN users u ON u.id = p.user_id
       WHERE ${whereSql}
       LIMIT 1`
    )
    .bind(bindVal)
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

  // Incrementar lectura física NFC (?origen=nfc) separadamente de visitas por enlace/QR
  ctx.waitUntil(
    (async () => {
      if (fromNfc) {
        await env.digital
          .prepare(
            "INSERT INTO profile_metrics (profile_id, nfc_taps, updated_at) VALUES (?, 1, ?) ON CONFLICT(profile_id) DO UPDATE SET nfc_taps = nfc_taps + 1, updated_at = excluded.updated_at"
          )
          .bind(profileId, now)
          .run();
        if (keychainToken) {
          await env.digital
            .prepare("UPDATE nfc_keychains SET nfc_taps = nfc_taps + 1, updated_at = ? WHERE token = ?")
            .bind(now, keychainToken)
            .run();
        }
      } else {
        await env.digital
          .prepare(
            "INSERT INTO profile_metrics (profile_id, visits, updated_at) VALUES (?, 1, ?) ON CONFLICT(profile_id) DO UPDATE SET visits = visits + 1, updated_at = excluded.updated_at"
          )
          .bind(profileId, now)
          .run();
      }
    })()
  );

  const [mediaRes, metricsRow, reviewSummary, meta] = await Promise.all([
    env.digital
      .prepare("SELECT * FROM profile_media WHERE profile_id = ? AND is_deleted = 0 ORDER BY sort_order ASC, created_at ASC")
      .bind(profileId)
      .all<Record<string, unknown>>(),
    env.digital
      .prepare("SELECT visits, nfc_taps, vcard_downloads FROM profile_metrics WHERE profile_id = ?")
      .bind(profileId)
      .first<{ visits: number; nfc_taps: number; vcard_downloads: number }>(),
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
      visits: (metricsRow?.visits || 0) + (fromNfc ? 0 : 1),
      nfc_taps: (metricsRow?.nfc_taps || 0) + (fromNfc ? 1 : 0),
      vcard_downloads: metricsRow?.vcard_downloads || 0,
    },
    ratingAvg: avg,
    ratingCount: reviewSummary?.cnt || 0,
    privacyNoticeText: meta.privacyText,
    courtesyUrl: meta.courtesyUrl,
    canonicalUrl,
    fromNfc,
  });

  return htmlResponse(html, 200, "public, max-age=15");
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const fromNfc = url.searchParams.get("origen") === "nfc";

    try {
      // 1. Raíz '/' en dominio público -> redirige a la pantalla de Bienvenida / Iniciar sesión del Panel del Cliente
      if (path === "/" || path === "") {
        return Response.redirect(env.CLIENT_PANEL_URL, 302);
      }

      // 2. Recursos estáticos CSS / JS
      if (path.startsWith("/css/") || path.startsWith("/js/") || path === "/favicon.ico") {
        const asset = await env.ASSETS.fetch(request);
        return applySecurityHeaders(asset);
      }

      // 3. Multimedia desde R2 (env.card) con cache inmutable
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

      // 4. API pública (vCard, reseñas 1x/2x, denuncias, eventos, directorio JSON)
      if (path.startsWith("/api/public/")) {
        return handlePublicApi(request, env, url);
      }

      // 5. Directorio Público (/directorio)
      if (path === "/directorio" || path === "/directorio/") {
        const meta = await loadPrivacyAndCourtesy(env);
        const now = nowIso();
        const ads = await env.digital
          .prepare("SELECT slot_id, target_url, image_r2_key, active, expires_at FROM ad_slots WHERE slot_id IN ('directory_header','directory_footer')")
          .all<Record<string, unknown>>();
        const resolveBanner = (slotId: string) => {
          const s = (ads.results || []).find((x) => x.slot_id === slotId);
          const live = s && Number(s.active) === 1 && (!s.expires_at || String(s.expires_at) > now) && Boolean(s.image_r2_key);
          if (live) {
            return {
              image_url: `/media/${encodeURIComponent(String(s.image_r2_key))}`,
              target_url: String(s.target_url || env.CLIENT_PANEL_URL),
            };
          }
          return {
            image_url: meta.fallbackBannerKey ? `/media/${encodeURIComponent(meta.fallbackBannerKey)}` : null,
            target_url: env.CLIENT_PANEL_URL,
          };
        };

        return htmlResponse(
          renderDirectoryHtml({
            panelUrl: env.CLIENT_PANEL_URL,
            headerBanner: resolveBanner("directory_header"),
            footerBanner: resolveBanner("directory_footer"),
            privacyNoticeText: meta.privacyText,
          }),
          200,
          "public, max-age=30"
        );
      }

      // 6. Llaveros NFC Pregrabados (/llavero/{token}?origen=nfc)
      const keychainMatch = path.match(/^\/llavero\/([^/]+)\/?$/);
      if (keychainMatch) {
        const token = decodeURIComponent(keychainMatch[1]);
        const kc = await env.digital
          .prepare("SELECT token, status, profile_id FROM nfc_keychains WHERE token = ?")
          .bind(token)
          .first<{ token: string; status: string; profile_id: string | null }>();

        if (!kc) {
          return applySecurityHeaders(new Response("Llavero NFC no encontrado.", { status: 404 }));
        }

        // Si está 'disponible', abre directamente el formulario de registro del Llavero sin NIP inicial
        if (kc.status === "disponible") {
          return Response.redirect(`${env.CLIENT_PANEL_URL}/activar-llavero/${encodeURIComponent(kc.token)}`, 302);
        }

        if (!kc.profile_id) {
          return applySecurityHeaders(new Response("Llavero sin perfil vinculado.", { status: 404 }));
        }

        const canonical = `${env.PUBLIC_SITE_URL}/llavero/${encodeURIComponent(kc.token)}`;
        return serveProfileByQuery(env, ctx, "p.id = ?", kc.profile_id, fromNfc, canonical, kc.token);
      }

      // 7. Ruta limpia de perfil público (/{slug} y /{slug}?origen=nfc)
      const slugMatch = path.match(/^\/([a-z0-9][a-z0-9-]{0,79})\/?$/i);
      if (slugMatch) {
        const slug = slugMatch[1].toLowerCase();
        const canonical = `${env.PUBLIC_SITE_URL}/${encodeURIComponent(slug)}`;
        return serveProfileByQuery(env, ctx, "p.slug = ?", slug, fromNfc, canonical);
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
