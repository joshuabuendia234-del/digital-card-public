import type { Env } from '../types';
import { ensureBootstrapped } from '../lib/bootstrap';
import { computeVisitorHash, jsonResponse } from '../lib/security';
import { checkBlacklist } from '../lib/utils';

export async function handleSubmitReview(slugFinal: string, request: Request, env: Env): Promise<Response> {
  await ensureBootstrapped(env);
  const perfil = await env.digital
    .prepare("SELECT id FROM perfiles WHERE slug_final = ? AND estado_perfil = 'activo' LIMIT 1")
    .bind(decodeURIComponent(slugFinal))
    .first<{ id: string }>();

  if (!perfil) return jsonResponse({ error: 'Perfil no disponible para calificaciones.' }, 404);

  let body: { authorName?: string; rating?: number; comment?: string; deviceFingerprint?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Solicitud inválida.' }, 400);
  }

  const authorName = String(body.authorName || '').trim().slice(0, 60);
  const comment = String(body.comment || '').trim().slice(0, 500);
  const rating = Math.round(Number(body.rating));

  if (!authorName || authorName.length < 2) {
    return jsonResponse({ error: 'Escribe tu nombre (mínimo 2 caracteres).' }, 400);
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return jsonResponse({ error: 'La calificación debe ser de 1 a 5 estrellas.' }, 400);
  }

  // Synchronous non-AI blacklist audit in D1 (lista_negra)
  const audit = await checkBlacklist(env.digital, authorName, comment);
  if (!audit.clean) {
    return jsonResponse(
      { error: 'Tu opinión fue bloqueada por el filtro automático de respeto (lenguaje ofensivo o inapropiado detectado).' },
      422
    );
  }

  const hash = await computeVisitorHash(request, `resena:${perfil.id}`, String(body.deviceFingerprint || ''));
  const existing = await env.digital
    .prepare('SELECT id FROM resenas WHERE perfil_id = ? AND huella_sha256 = ? LIMIT 1')
    .bind(perfil.id, hash)
    .first();

  if (existing) {
    return jsonResponse({ error: 'Ya registraste tu voto desde este dispositivo (límite: 1 voto por dispositivo).' }, 409);
  }

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  await env.digital
    .prepare('INSERT INTO resenas (id, perfil_id, huella_sha256, autor, calificacion, comentario, fecha) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, perfil.id, hash, authorName, rating, comment || null, nowIso)
    .run();

  const agg = await env.digital
    .prepare('SELECT COUNT(*) as total, COALESCE(AVG(calificacion), 0) as avg_rating FROM resenas WHERE perfil_id = ?')
    .bind(perfil.id)
    .first<{ total: number; avg_rating: number }>();

  return jsonResponse(
    {
      ok: true,
      review: { id, autor: authorName, calificacion: rating, comentario: comment || null, fecha: nowIso },
      reputation: { average: Number((agg?.avg_rating || rating).toFixed(1)), total: agg?.total || 1 },
    },
    201
  );
}

export async function handleSubmitComplaint(slugFinal: string, request: Request, env: Env): Promise<Response> {
  await ensureBootstrapped(env);
  const perfil = await env.digital
    .prepare("SELECT id FROM perfiles WHERE slug_final = ? AND estado_perfil != 'respaldo_oculto' LIMIT 1")
    .bind(decodeURIComponent(slugFinal))
    .first<{ id: string }>();

  if (!perfil) return jsonResponse({ error: 'Perfil no encontrado.' }, 404);

  let body: { reason?: string; details?: string; deviceFingerprint?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Solicitud inválida.' }, 400);
  }

  const motivo = String(body.reason || '').trim().slice(0, 120);
  const detalles = String(body.details || '').trim().slice(0, 1000);
  if (!motivo || detalles.length < 15) {
    return jsonResponse({ error: 'Indica el motivo y una descripción fundamentada (mínimo 15 caracteres).' }, 400);
  }

  const hash = await computeVisitorHash(request, `denuncia:${perfil.id}`, String(body.deviceFingerprint || ''));
  const existing = await env.digital
    .prepare('SELECT id FROM denuncias WHERE perfil_id = ? AND huella_sha256 = ? LIMIT 1')
    .bind(perfil.id, hash)
    .first();

  if (existing) {
    return jsonResponse({ error: 'Ya enviaste una denuncia desde este dispositivo hacia este perfil.' }, 409);
  }

  await env.digital
    .prepare("INSERT INTO denuncias (id, perfil_id, huella_sha256, motivo, detalles, fecha, estado) VALUES (?, ?, ?, ?, ?, ?, 'abierta')")
    .bind(crypto.randomUUID(), perfil.id, hash, motivo, detalles, new Date().toISOString())
    .run();

  return jsonResponse({ ok: true, message: 'Reporte enviado al Buzón de Quejas y Denuncias para revisión manual.' }, 201);
}

export async function handleServeR2Media(key: string, env: Env): Promise<Response> {
  const cleanKey = decodeURIComponent(key).replace(/^\/+/, '');
  if (!cleanKey || cleanKey.includes('..') || cleanKey.startsWith('backups/') || cleanKey.startsWith('respaldos/') || cleanKey.endsWith('.keep')) {
    return new Response('Forbidden', { status: 403 });
  }
  const obj = await env.card.get(cleanKey);
  if (!obj) return new Response('Not Found', { status: 404 });

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/octet-stream');
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(obj.body, { status: 200, headers });
}
