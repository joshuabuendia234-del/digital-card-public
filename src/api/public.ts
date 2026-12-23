import {
  applySecurityHeaders,
  computeVisitorHash,
  isAllowedExternalUrl,
  jsonResponse,
  parseSessionPayloadUnsafe,
  sanitizePlainText,
} from "../lib/security";
import { logStructured, normalizeTextForFilter, nowIso, safeJsonParse } from "../lib/utils";

async function checkProfanitySync(db: D1Database, text: string): Promise<string | null> {
  const normalized = normalizeTextForFilter(text);
  const words = await db.prepare("SELECT word FROM profanity_words").all<{ word: string }>();
  for (const row of words.results || []) {
    const w = normalizeTextForFilter(row.word);
    if (!w) continue;
    const regex = new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i");
    if (regex.test(normalized)) return row.word;
  }
  return null;
}

interface DirRow {
  id: string;
  user_id: string;
  profile_type: string;
  bundle_group_id: string | null;
  slug: string;
  status: string;
  public_alias: string | null;
  profession_or_category: string | null;
  categoria: string;
  subcategoria: string | null;
  especialidad: string | null;
  estado_origen: string | null;
  municipio: string | null;
  coverage_states_json: string | null;
  profile_photo_key: string | null;
  logo_key: string | null;
  tagline: string | null;
  whatsapp_country_code: string | null;
  whatsapp_number: string | null;
  tipo_perfil: string;
  url_externa: string | null;
  directorio_activo: number;
  destacado: number;
  vigencia_directorio: string | null;
  reviews_enabled: number;
  expires_at: string | null;
  legal_full_name: string | null;
  avg_rating: number;
  total_reviews: number;
}

function isDestacadoVigente(r: DirRow, today: string): boolean {
  return Number(r.destacado) === 1 && (!r.vigencia_directorio || r.vigencia_directorio >= today);
}

function sortDirectoryItems(list: DirRow[], today: string): DirRow[] {
  return [...list].sort((a, b) => {
    const aDest = isDestacadoVigente(a, today) ? 1 : 0;
    const bDest = isDestacadoVigente(b, today) ? 1 : 0;
    if (bDest !== aDest) return bDest - aDest;
    const diffRating = Number(b.avg_rating || 0) - Number(a.avg_rating || 0);
    if (diffRating !== 0) return diffRating;
    return Number(b.total_reviews || 0) - Number(a.total_reviews || 0);
  });
}

function mapDirectoryCard(item: DirRow, env: Env, today: string) {
  const isExternal = item.tipo_perfil === "externo";
  const isBundleWeb = !isExternal && Boolean(item.bundle_group_id) && item.profile_type === "web";
  const targetUrl =
    isExternal && item.url_externa && isAllowedExternalUrl(item.url_externa)
      ? item.url_externa
      : `${env.PUBLIC_SITE_URL}/${item.slug}`;

  const waNum = String(item.whatsapp_number || "").replace(/\D/g, "");
  const waCC = String(item.whatsapp_country_code || "52").replace(/\D/g, "") || "52";
  const displayName = item.public_alias || item.legal_full_name || "Proveedor";

  return {
    id: item.id,
    tipo_perfil: item.tipo_perfil,
    profile_type: item.profile_type,
    es_2x1: Boolean(item.bundle_group_id),
    display_name: displayName,
    especialidad: item.especialidad || item.profession_or_category || item.subcategoria || item.categoria,
    categoria: item.categoria,
    subcategoria: item.subcategoria || "",
    estado_origen: item.estado_origen || "",
    municipio: item.municipio || "",
    tagline: item.tagline || "",
    photo_url: item.profile_photo_key
      ? `/media/${encodeURIComponent(item.profile_photo_key)}`
      : item.logo_key
      ? `/media/${encodeURIComponent(item.logo_key)}`
      : null,
    rating_promedio: Number(Number(item.avg_rating || 0).toFixed(1)),
    total_resenas: Number(item.total_reviews || 0),
    destacado: isDestacadoVigente(item, today),
    url_destino: targetUrl,
    cta_label: isExternal || isBundleWeb || item.profile_type === "web" ? "Visitar Sitio" : "Ver Perfil",
    open_new_tab: isExternal,
    whatsapp_url:
      waNum.length >= 7
        ? `https://wa.me/${waCC}${waNum}?text=${encodeURIComponent(`Hola ${displayName}, vi tu perfil en el Directorio Público.`)}`
        : null,
  };
}

export async function handlePublicApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method;

  try {
    // 1. Descarga de tarjeta de contacto vCard (.vcf)
    const vcardMatch = path.match(/^\/api\/public\/profile\/([^/]+)\/vcard$/);
    if (vcardMatch && method === "GET") {
      const slug = decodeURIComponent(vcardMatch[1]);
      const p = await env.digital
        .prepare(
          `SELECT p.id, p.slug, p.public_alias, p.profession_or_category, p.phone_country_code, p.phone_number,
                  p.email_public, p.municipio, p.estado_origen, u.legal_full_name
           FROM profiles p JOIN users u ON u.id = p.user_id
           WHERE p.slug = ? AND p.status = 'active'`
        )
        .bind(slug)
        .first<Record<string, string | null>>();
      if (!p) return new Response("Perfil no encontrado", { status: 404 });

      await env.digital
        .prepare(
          "INSERT INTO profile_metrics (profile_id, vcard_downloads, updated_at) VALUES (?, 1, ?) ON CONFLICT(profile_id) DO UPDATE SET vcard_downloads = vcard_downloads + 1, updated_at = excluded.updated_at"
        )
        .bind(p.id, nowIso())
        .run();

      const displayName = (p.public_alias || p.legal_full_name || "Contacto").replace(/[\r\n;]/g, " ");
      const phone = p.phone_number ? `+${p.phone_country_code || "52"}${p.phone_number}` : "";
      const loc = [p.municipio, p.estado_origen].filter(Boolean).join(", ");
      const lines = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `FN:${displayName}`,
        p.profession_or_category ? `TITLE:${p.profession_or_category.replace(/[\r\n;]/g, " ")}` : "",
        phone ? `TEL;TYPE=CELL:${phone}` : "",
        p.email_public ? `EMAIL:${p.email_public.replace(/[\r\n;]/g, "")}` : "",
        loc ? `ADR:;;;${loc.replace(/[\r\n;]/g, " ")};;;` : "",
        `URL:${env.PUBLIC_SITE_URL}/${p.slug}`,
        "END:VCARD",
      ].filter(Boolean);

      return applySecurityHeaders(
        new Response(lines.join("\r\n"), {
          status: 200,
          headers: {
            "Content-Type": "text/vcard; charset=utf-8",
            "Content-Disposition": `attachment; filename="${p.slug}.vcf"`,
            "Cache-Control": "no-store",
          },
        })
      );
    }

    // 2. Registro de interacciones
    const eventMatch = path.match(/^\/api\/public\/profile\/([^/]+)\/event$/);
    if (eventMatch && method === "POST") {
      const profileId = eventMatch[1];
      const body = (await request.json()) as { type: string };
      const colMap: Record<string, string> = {
        call: "calls",
        whatsapp: "whatsapp_clicks",
        maps: "maps_clicks",
        social: "social_clicks",
        video: "video_clicks",
      };
      const col = colMap[body.type];
      if (!col) return jsonResponse({ error: "Evento inválido." }, 400);
      await env.digital
        .prepare(
          `INSERT INTO profile_metrics (profile_id, ${col}, updated_at) VALUES (?, 1, ?)
           ON CONFLICT(profile_id) DO UPDATE SET ${col} = ${col} + 1, updated_at = excluded.updated_at`
        )
        .bind(profileId, nowIso())
        .run();
      return jsonResponse({ ok: true });
    }

    // 3. Sistema de Doble Votación (1× Libre | 2× "Cliente con NIP")
    const reviewsMatch = path.match(/^\/api\/public\/profile\/([^/]+)\/reviews$/);
    if (reviewsMatch && method === "GET") {
      const profileId = reviewsMatch[1];
      const rows = await env.digital
        .prepare(
          "SELECT id, author_name, rating, vote_weight, vote_mode, badge_label, comment, created_at FROM reviews WHERE profile_id = ? ORDER BY created_at DESC LIMIT 80"
        )
        .bind(profileId)
        .all();
      const summary = await env.digital
        .prepare(
          "SELECT COUNT(*) AS total_reviews, COALESCE(SUM(rating * vote_weight), 0) AS weighted_sum, COALESCE(SUM(vote_weight), 0) AS weight_total FROM reviews WHERE profile_id = ?"
        )
        .bind(profileId)
        .first<{ total_reviews: number; weighted_sum: number; weight_total: number }>();

      const avg = summary && summary.weight_total > 0 ? Number((summary.weighted_sum / summary.weight_total).toFixed(2)) : 0;
      return jsonResponse({ average: avg, total_reviews: summary?.total_reviews || 0, items: rows.results || [] });
    }

    if (reviewsMatch && method === "POST") {
      const profileId = reviewsMatch[1];
      const profile = await env.digital
        .prepare(
          `SELECT p.id, p.user_id, p.reviews_enabled, p.status, u.email AS owner_email, u.phone_number AS owner_phone, u.device_hash AS owner_device_hash
           FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.id = ?`
        )
        .bind(profileId)
        .first<{
          id: string;
          user_id: string;
          reviews_enabled: number;
          status: string;
          owner_email: string;
          owner_phone: string | null;
          owner_device_hash: string | null;
        }>();

      if (!profile || profile.status !== "active" || profile.reviews_enabled !== 1) {
        return jsonResponse({ error: "Las calificaciones no están habilitadas para este perfil." }, 403);
      }

      const body = (await request.json()) as {
        author_name: string;
        rating: number;
        comment?: string;
        vote_mode: "free" | "service_nip";
        service_nip?: string;
        voter_phone?: string;
      };

      const visitorHash = await computeVisitorHash(request);
      const ssoHint = parseSessionPayloadUnsafe(request);
      const cleanVoterPhone = String(body.voter_phone || "").replace(/\D/g, "");
      if (
        (ssoHint?.uid && ssoHint.uid === profile.user_id) ||
        (ssoHint?.email && ssoHint.email.toLowerCase() === profile.owner_email.toLowerCase()) ||
        (profile.owner_device_hash && profile.owner_device_hash === visitorHash) ||
        (profile.owner_phone && cleanVoterPhone && cleanVoterPhone.endsWith(profile.owner_phone))
      ) {
        return jsonResponse({ error: "No está permitido calificar tu propio perfil (bloqueo anti-autocalificación)." }, 403);
      }

      const authorName = sanitizePlainText(body.author_name, 80);
      const comment = sanitizePlainText(body.comment || "", 600);
      const rating = Math.round(Number(body.rating));
      if (!authorName || rating < 1 || rating > 5) {
        return jsonResponse({ error: "Nombre y calificación entre 1 y 5 estrellas son obligatorios." }, 400);
      }

      const existingVote = await env.digital
        .prepare("SELECT id FROM reviews WHERE profile_id = ? AND reviewer_hash = ?")
        .bind(profileId, visitorHash)
        .first();
      if (existingVote) {
        return jsonResponse({ error: "Este dispositivo ya emitió una calificación para este perfil." }, 409);
      }

      const badWord = await checkProfanitySync(env.digital, `${authorName} ${comment}`);
      if (badWord) {
        return jsonResponse({ error: "Tu comentario contiene lenguaje prohibido y fue bloqueado por el filtro." }, 400);
      }

      let voteWeight = 1;
      let voteMode: "free" | "service_nip" = "free";
      let badgeLabel: string | null = null;
      let usedNipCode: string | null = null;

      if (body.vote_mode === "service_nip") {
        const nipCode = sanitizePlainText(body.service_nip || "", 32).toUpperCase();
        if (!nipCode) return jsonResponse({ error: "Ingresa tu NIP de servicio contratado." }, 400);
        const nipRow = await env.digital
          .prepare("SELECT code FROM service_review_nips WHERE code = ? AND profile_id = ? AND status = 'available'")
          .bind(nipCode, profileId)
          .first<{ code: string }>();
        if (!nipRow) return jsonResponse({ error: "NIP de servicio contratado inválido o ya utilizado." }, 400);

        const consumeRes = await env.digital
          .prepare("UPDATE service_review_nips SET status = 'used', used_by_hash = ?, used_at = ? WHERE code = ? AND status = 'available'")
          .bind(visitorHash, nowIso(), nipRow.code)
          .run();
        if (!consumeRes.meta?.changes) return jsonResponse({ error: "Este NIP de servicio acaba de ser consumido." }, 409);

        voteWeight = 2;
        voteMode = "service_nip";
        badgeLabel = "Cliente con NIP";
        usedNipCode = nipRow.code;
      }

      await env.digital
        .prepare(
          `INSERT INTO reviews (id, profile_id, reviewer_hash, author_name, rating, vote_weight, vote_mode, badge_label, service_nip_code, comment, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), profileId, visitorHash, authorName, rating, voteWeight, voteMode, badgeLabel, usedNipCode, comment, nowIso())
        .run();

      return jsonResponse({ ok: true, vote_weight: voteWeight, badge_label: badgeLabel });
    }

    // 4. Buzón de Quejas y Denuncias
    const complaintMatch = path.match(/^\/api\/public\/profile\/([^/]+)\/complaint$/);
    if (complaintMatch && method === "POST") {
      const profileId = complaintMatch[1];
      const body = (await request.json()) as { reason: string; details: string };
      const reason = sanitizePlainText(body.reason, 120);
      const details = sanitizePlainText(body.details, 1000);
      if (!reason || details.length < 10) {
        return jsonResponse({ error: "Indica el motivo y un detalle de al menos 10 caracteres." }, 400);
      }
      const reporterHash = await computeVisitorHash(request);
      const dup = await env.digital
        .prepare("SELECT id FROM complaints WHERE profile_id = ? AND reporter_hash = ?")
        .bind(profileId, reporterHash)
        .first();
      if (dup) return jsonResponse({ error: "Ya enviaste una denuncia para este perfil desde este dispositivo." }, 409);

      await env.digital
        .prepare("INSERT INTO complaints (id, profile_id, reporter_hash, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)")
        .bind(crypto.randomUUID(), profileId, reporterHash, reason, details, nowIso())
        .run();

      return jsonResponse({ ok: true, message: "Tu reporte fue recibido por el equipo administrador de DIGITAL CARD." });
    }

    // 5. API OFICIAL DEL DIRECTORIO PÚBLICO (GET /api/directorio y alias /api/public/directory)
    if ((path === "/api/directorio" || path === "/api/public/directory") && method === "GET") {
      const now = nowIso();
      const today = now.slice(0, 10);

      const q = sanitizePlainText(url.searchParams.get("q") || "", 80).toLowerCase();
      const categoria = sanitizePlainText(url.searchParams.get("categoria") || url.searchParams.get("category") || "", 60);
      const subcategoria = sanitizePlainText(url.searchParams.get("subcategoria") || "", 40);
      const estado = sanitizePlainText(url.searchParams.get("estado") || url.searchParams.get("state") || "", 80);
      const municipio = sanitizePlainText(url.searchParams.get("municipio") || url.searchParams.get("municipality") || "", 80);
      const especialidad = sanitizePlainText(url.searchParams.get("especialidad") || "", 80);

      // 1) Consultar modo_monetizacion en directorio_config
      const dirCfg = await env.digital
        .prepare("SELECT modo_monetizacion FROM directorio_config WHERE id = 1")
        .first<{ modo_monetizacion: string }>()
        .catch(() => null);
      const modoMonetizacion = dirCfg?.modo_monetizacion === "pago" ? "pago" : "gratuito";

      const whereVisibility =
        modoMonetizacion === "pago"
          ? `p.directorio_activo = 1
             AND (p.vigencia_directorio IS NULL OR p.vigencia_directorio = '' OR p.vigencia_directorio >= ?)
             AND (COALESCE(p.tipo_perfil,'interno') = 'externo' OR (p.status = 'active' AND (p.expires_at IS NULL OR p.expires_at > ?)))`
          : `(
               (COALESCE(p.tipo_perfil,'interno') = 'interno' AND p.reviews_enabled = 1 AND p.status = 'active' AND (p.expires_at IS NULL OR p.expires_at > ?))
               OR
               (COALESCE(p.tipo_perfil,'interno') = 'externo' AND p.directorio_activo = 1 AND (p.vigencia_directorio IS NULL OR p.vigencia_directorio = '' OR p.vigencia_directorio >= ?))
             )`;

      const bindA = modoMonetizacion === "pago" ? today : now;
      const bindB = modoMonetizacion === "pago" ? now : today;

      const rawRes = await env.digital
        .prepare(
          `SELECT
             p.id, p.user_id, p.profile_type, p.bundle_group_id, p.slug, p.status,
             p.public_alias, p.profession_or_category,
             COALESCE(NULLIF(p.categoria,''), NULLIF(p.directory_category,''), 'Otro') AS categoria,
             p.subcategoria, p.especialidad,
             COALESCE(NULLIF(p.estado_origen,''), NULLIF(p.state_name,''), '') AS estado_origen,
             COALESCE(NULLIF(p.municipio,''), NULLIF(p.municipality_name,''), '') AS municipio,
             p.coverage_states_json, p.profile_photo_key, p.logo_key, p.tagline,
             p.whatsapp_country_code, p.whatsapp_number,
             COALESCE(p.tipo_perfil, 'interno') AS tipo_perfil,
             p.url_externa, p.directorio_activo, p.destacado, p.vigencia_directorio,
             p.reviews_enabled, p.expires_at,
             u.legal_full_name,
             COALESCE((SELECT SUM(r.rating * r.vote_weight) * 1.0 / NULLIF(SUM(r.vote_weight), 0) FROM reviews r WHERE r.profile_id = p.id), 0) AS avg_rating,
             (SELECT COUNT(*) FROM reviews r WHERE r.profile_id = p.id) AS total_reviews
           FROM profiles p
           LEFT JOIN users u ON u.id = p.user_id
           WHERE (p.profile_type IN ('virtual','web') OR COALESCE(p.tipo_perfil,'interno') = 'externo')
             AND (${whereVisibility})`
        )
        .bind(bindA, bindB)
        .all<DirRow>();

      // Deduplicar 2x1: interno con paquete 2x1 prioriza URL de Página Web
      const byBundle = new Map<string, DirRow>();
      const standalone: DirRow[] = [];
      for (const r of rawRes.results || []) {
        // Normalizar legacy "Artístico y Eventos" a "Música y Entretenimiento"
        if (r.categoria === "Artístico y Eventos") r.categoria = "Música y Entretenimiento";
        if (r.tipo_perfil === "externo" || !r.bundle_group_id) {
          standalone.push(r);
          continue;
        }
        const prev = byBundle.get(r.bundle_group_id);
        if (!prev || r.profile_type === "web") {
          byBundle.set(r.bundle_group_id, r);
        }
      }
      const allEligible: DirRow[] = [...standalone, ...byBundle.values()];

      // Subconjunto filtrado por categoría (para catálogos DISTINCT dinámicos)
      const inCategory = categoria ? allEligible.filter((r) => r.categoria === categoria) : allEligible;

      // Catálogos DISTINCT activos según categoría y zona seleccionada (ocultando opciones vacías)
      const distinctSorted = (arr: Array<string | null | undefined>) =>
        Array.from(new Set(arr.map((x) => (x || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, "es"));

      const inCatAndState = estado
        ? inCategory.filter((r) => {
            const cov = safeJsonParse<string[]>(r.coverage_states_json, []);
            return r.estado_origen === estado || cov.includes(estado);
          })
        : inCategory;

      const inCatStateMun = municipio
        ? inCatAndState.filter((r) => (r.municipio || "").toLowerCase() === municipio.toLowerCase())
        : inCatAndState;

      const inCatStateMunSub = subcategoria
        ? inCatStateMun.filter((r) => (r.subcategoria || "") === subcategoria)
        : inCatStateMun;

      const catalogos = {
        estados: distinctSorted(inCategory.map((r) => r.estado_origen)),
        municipios: distinctSorted(inCatAndState.map((r) => r.municipio)),
        subcategorias: distinctSorted(inCatStateMun.map((r) => r.subcategoria)),
        especialidades: distinctSorted(
          inCatStateMunSub.map((r) => r.especialidad || r.profession_or_category)
        ),
      };

      // Aplicar todos los filtros al listado principal
      const matched = inCatStateMunSub.filter((r) => {
        if (especialidad) {
          const esp = (r.especialidad || r.profession_or_category || "").toLowerCase();
          if (esp !== especialidad.toLowerCase()) return false;
        }
        if (q) {
          const hay = `${r.public_alias || ""} ${r.legal_full_name || ""} ${r.especialidad || ""} ${r.profession_or_category || ""} ${r.tagline || ""} ${r.municipio || ""} ${r.estado_origen || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const sortedMatched = sortDirectoryItems(matched, today);

      // Sugerencias de Municipios Cercanos: SIEMPRE cuando se filtra por estado_origen y municipio
      // (incluso si sí hay resultados en el municipio elegido), mismos filtros de categoría/subcategoría, otros municipios del mismo Estado
      let sugerenciasCercanas: ReturnType<typeof mapDirectoryCard>[] = [];
      if (estado && municipio) {
        const nearby = inCatAndState.filter((r) => {
          const sameState = r.estado_origen === estado;
          const otherMun = Boolean(r.municipio) && (r.municipio || "").toLowerCase() !== municipio.toLowerCase();
          const matchSub = !subcategoria || (r.subcategoria || "") === subcategoria;
          return sameState && otherMun && matchSub;
        });
        sugerenciasCercanas = sortDirectoryItems(nearby, today)
          .slice(0, 12)
          .map((item) => mapDirectoryCard(item, env, today));
      }

      // Banner superior por categoría / subcategoría con evaluación de vigencia y modo_respaldo ('digital_card' | 'oculto')
      let bannerKey = "Otro";
      if (subcategoria === "Música") bannerKey = "Música";
      else if (subcategoria === "Entretenimiento") bannerKey = "Entretenimiento";
      else if (categoria === "Música y Entretenimiento") bannerKey = "Música";
      else if (categoria === "Profesionistas y Oficios") bannerKey = "Profesionistas y Oficios";

      const bannerRow = await env.digital
        .prepare("SELECT * FROM directorio_banners WHERE categoria = ?")
        .bind(bannerKey)
        .first<{ imagen_url: string | null; enlace_destino: string | null; activo: number; vigencia: string | null; modo_respaldo: string }>()
        .catch(() => null);

      let banner: { tipo: "sponsor" | "digital_card"; imagen_url: string | null; enlace_destino: string; categoria: string } | null = null;
      const bannerLive =
        bannerRow &&
        Number(bannerRow.activo) === 1 &&
        Boolean(bannerRow.imagen_url) &&
        (!bannerRow.vigencia || bannerRow.vigencia >= today);

      if (bannerLive && bannerRow) {
        banner = {
          tipo: "sponsor",
          imagen_url: bannerRow.imagen_url,
          enlace_destino: bannerRow.enlace_destino || env.CLIENT_PANEL_URL,
          categoria: bannerKey,
        };
      } else if (!bannerRow || bannerRow.modo_respaldo !== "oculto") {
        const fbRow = await env.digital
          .prepare("SELECT value FROM platform_settings WHERE key = 'fallback_banner_key'")
          .first<{ value: string }>()
          .catch(() => null);
        banner = {
          tipo: "digital_card",
          imagen_url: fbRow?.value ? `/media/${encodeURIComponent(fbRow.value)}` : null,
          enlace_destino: env.CLIENT_PANEL_URL,
          categoria: bannerKey,
        };
      }

      return jsonResponse({
        modo_monetizacion: modoMonetizacion,
        banner,
        catalogos,
        items: sortedMatched.map((item) => mapDirectoryCard(item, env, today)),
        sugerencias_cercanas: sugerenciasCercanas,
      });
    }

    return jsonResponse({ error: "Ruta pública no encontrada." }, 404);
  } catch (err) {
    logStructured("error", "Public API error", { path, error: err instanceof Error ? err.message : String(err) });
    return jsonResponse({ error: "Error en la API pública." }, 500);
  }
}
