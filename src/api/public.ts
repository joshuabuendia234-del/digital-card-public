import {
  applySecurityHeaders,
  computeVisitorHash,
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
    if (regex.test(normalized)) {
      return row.word;
    }
  }
  return null;
}

export async function handlePublicApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method;

  try {
    // 1. Descarga de tarjeta de contacto vCard (.vcf) + conteo métrico
    const vcardMatch = path.match(/^\/api\/public\/profile\/([^/]+)\/vcard$/);
    if (vcardMatch && method === "GET") {
      const slug = decodeURIComponent(vcardMatch[1]);
      const p = await env.digital
        .prepare(
          `SELECT p.id, p.slug, p.public_alias, p.profession_or_category, p.phone_country_code, p.phone_number,
                  p.email_public, p.address_text, u.legal_full_name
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
      const lines = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `FN:${displayName}`,
        p.profession_or_category ? `TITLE:${p.profession_or_category.replace(/[\r\n;]/g, " ")}` : "",
        phone ? `TEL;TYPE=CELL:${phone}` : "",
        p.email_public ? `EMAIL:${p.email_public.replace(/[\r\n;]/g, "")}` : "",
        p.address_text ? `ADR:;;${p.address_text.replace(/[\r\n;]/g, " ")};;;;` : "",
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

    // 2. Registro de interacciones (llamada, WhatsApp, Maps, redes, video)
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

    // 3. Sistema de Doble Votación (1× Libre | 2× "Cliente con NIP") + Bloqueo dueño + SHA-256 + Filtro sin IA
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

      const avg =
        summary && summary.weight_total > 0
          ? Number((summary.weighted_sum / summary.weight_total).toFixed(2))
          : 0;
      return jsonResponse({
        average: avg,
        total_reviews: summary?.total_reviews || 0,
        items: rows.results || [],
      });
    }

    if (reviewsMatch && method === "POST") {
      const profileId = reviewsMatch[1];
      const profile = await env.digital
        .prepare(
          `SELECT p.id, p.user_id, p.reviews_enabled, p.status, u.email AS owner_email, u.phone_number AS owner_phone, u.device_hash AS owner_device_hash
           FROM profiles p JOIN users u ON u.id = p.user_id
           WHERE p.id = ?`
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

      // Bloqueo técnico de autocalificación por cuenta SSO, dispositivo registrado o teléfono del propietario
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

      // Verificar si este dispositivo ya votó en este perfil (impide doble voto incluso con otro NIP)
      const existingVote = await env.digital
        .prepare("SELECT id FROM reviews WHERE profile_id = ? AND reviewer_hash = ?")
        .bind(profileId, visitorHash)
        .first();
      if (existingVote) {
        return jsonResponse(
          { error: "Este dispositivo ya emitió una calificación para este perfil (límite estricto de 1 reseña por dispositivo)." },
          409
        );
      }

      // Auditoría síncrona sin IA mediante lista negra léxica en D1
      const badWord = await checkProfanitySync(env.digital, `${authorName} ${comment}`);
      if (badWord) {
        return jsonResponse(
          { error: "Tu comentario contiene lenguaje prohibido o términos sensibles y fue bloqueado por el filtro." },
          400
        );
      }

      let voteWeight = 1;
      let voteMode: "free" | "service_nip" = "free";
      let badgeLabel: string | null = null;
      let usedNipCode: string | null = null;

      if (body.vote_mode === "service_nip") {
        const nipCode = sanitizePlainText(body.service_nip || "", 32).toUpperCase();
        if (!nipCode) {
          return jsonResponse({ error: "Ingresa tu NIP de servicio contratado para emitir un voto doble (2×)." }, 400);
        }
        const nipRow = await env.digital
          .prepare("SELECT code FROM service_review_nips WHERE code = ? AND profile_id = ? AND status = 'available'")
          .bind(nipCode, profileId)
          .first<{ code: string }>();
        if (!nipRow) {
          return jsonResponse({ error: "NIP de servicio contratado inválido, ya utilizado o no pertenece a este perfil." }, 400);
        }

        const consumeRes = await env.digital
          .prepare("UPDATE service_review_nips SET status = 'used', used_by_hash = ?, used_at = ? WHERE code = ? AND status = 'available'")
          .bind(visitorHash, nowIso(), nipRow.code)
          .run();
        if (!consumeRes.meta?.changes) {
          return jsonResponse({ error: "Este NIP de servicio acaba de ser consumido." }, 409);
        }

        voteWeight = 2;
        voteMode = "service_nip";
        // Etiqueta pública estricta: "Cliente con NIP" (jamás "Verificado")
        badgeLabel = "Cliente con NIP";
        usedNipCode = nipRow.code;
      }

      await env.digital
        .prepare(
          `INSERT INTO reviews (id, profile_id, reviewer_hash, author_name, rating, vote_weight, vote_mode, badge_label, service_nip_code, comment, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          profileId,
          visitorHash,
          authorName,
          rating,
          voteWeight,
          voteMode,
          badgeLabel,
          usedNipCode,
          comment,
          nowIso()
        )
        .run();

      return jsonResponse({ ok: true, vote_weight: voteWeight, badge_label: badgeLabel });
    }

    // 4. Buzón de Quejas y Denuncias (limitado por SHA-256 a 1 denuncia por dispositivo por perfil)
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
      if (dup) {
        return jsonResponse({ error: "Ya enviaste una denuncia para este perfil desde este dispositivo." }, 409);
      }

      await env.digital
        .prepare(
          `INSERT INTO complaints (id, profile_id, reporter_hash, reason, details, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'open', ?)`
        )
        .bind(crypto.randomUUID(), profileId, reporterHash, reason, details, nowIso())
        .run();

      return jsonResponse({
        ok: true,
        message: "Tu reporte fue recibido por el equipo administrador de DIGITAL CARD para revisión manual.",
      });
    }

    // 5. Directorio Público (JSON filtrable por búsqueda, Categoría y Estado/Municipio/Cobertura)
    if (path === "/api/public/directory" && method === "GET") {
      const q = sanitizePlainText(url.searchParams.get("q") || "", 80).toLowerCase();
      const category = sanitizePlainText(url.searchParams.get("category") || "", 60);
      const state = sanitizePlainText(url.searchParams.get("state") || "", 60);
      const municipality = sanitizePlainText(url.searchParams.get("municipality") || "", 60).toLowerCase();

      const rows = await env.digital
        .prepare(
          `SELECT
             p.id, p.user_id, p.profile_type, p.bundle_group_id, p.slug, p.keychain_token,
             p.public_alias, p.profession_or_category, p.directory_category, p.state_name,
             p.municipality_name, p.coverage_states_json, p.profile_photo_key, p.tagline,
             u.legal_full_name,
             COALESCE((SELECT SUM(r.rating * r.vote_weight) * 1.0 / NULLIF(SUM(r.vote_weight), 0) FROM reviews r WHERE r.profile_id = p.id), 0) AS avg_rating,
             (SELECT COUNT(*) FROM reviews r WHERE r.profile_id = p.id) AS total_reviews
           FROM profiles p
           JOIN users u ON u.id = p.user_id
           WHERE p.status = 'active' AND p.reviews_enabled = 1
             AND (p.expires_at IS NULL OR p.expires_at > ?)`
        )
        .bind(nowIso())
        .all<Record<string, unknown>>();

      // Si un usuario está en paquete combinado 2x1 con Página Web activa, enlazar prioritariamente a su Página Web
      const byBundle = new Map<string, Record<string, unknown>>();
      const standalone: Array<Record<string, unknown>> = [];

      for (const r of rows.results || []) {
        const bId = r.bundle_group_id ? String(r.bundle_group_id) : null;
        if (!bId) {
          standalone.push(r);
          continue;
        }
        const existing = byBundle.get(bId);
        if (!existing || r.profile_type === "web") {
          byBundle.set(bId, r);
        }
      }

      let combined = [...standalone, ...byBundle.values()];

      // Filtros de búsqueda, categoría y ubicación/cobertura
      combined = combined.filter((item) => {
        if (category && item.directory_category !== category) return false;
        const cov = safeJsonParse<string[]>(String(item.coverage_states_json || "[]"), []);
        if (state) {
          const matchesState = item.state_name === state || cov.includes(state);
          if (!matchesState) return false;
        }
        if (municipality) {
          const mun = String(item.municipality_name || "").toLowerCase();
          if (!mun.includes(municipality)) return false;
        }
        if (q) {
          const hay = `${item.public_alias || ""} ${item.legal_full_name || ""} ${item.profession_or_category || ""} ${item.tagline || ""} ${item.municipality_name || ""} ${item.state_name || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      // Ordenar por defecto de mayor a menor calificación ponderada (desempatando por total de opiniones)
      combined.sort((a, b) => {
        const diffRating = Number(b.avg_rating || 0) - Number(a.avg_rating || 0);
        if (diffRating !== 0) return diffRating;
        return Number(b.total_reviews || 0) - Number(a.total_reviews || 0);
      });

      const items = combined.map((item) => ({
        id: item.id,
        profile_type: item.profile_type,
        display_name: item.public_alias || item.legal_full_name || "Perfil",
        profession_or_category: item.profession_or_category || "",
        directory_category: item.directory_category || "Otro",
        state_name: item.state_name || "",
        municipality_name: item.municipality_name || "",
        coverage_states: safeJsonParse<string[]>(String(item.coverage_states_json || "[]"), []),
        tagline: item.tagline || "",
        photo_url: item.profile_photo_key ? `/media/${encodeURIComponent(String(item.profile_photo_key))}` : null,
        avg_rating: Number(Number(item.avg_rating || 0).toFixed(2)),
        total_reviews: Number(item.total_reviews || 0),
        url:
          item.profile_type === "llavero" && item.keychain_token
            ? `${env.PUBLIC_SITE_URL}/llavero/${item.keychain_token}`
            : `${env.PUBLIC_SITE_URL}/${item.slug}`,
      }));

      return jsonResponse({ items });
    }

    return jsonResponse({ error: "Ruta pública no encontrada." }, 404);
  } catch (err) {
    logStructured("error", "Public API error", { path, error: err instanceof Error ? err.message : String(err) });
    return jsonResponse({ error: "Error en la API pública." }, 500);
  }
}
