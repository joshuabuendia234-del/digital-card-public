export const CSP_HEADER_VALUE =
  "default-src 'self'; script-src 'self' https://accounts.google.com; frame-src 'self' https://accounts.google.com https://www.youtube.com https://www.youtube-nocookie.com https://www.tiktok.com https://www.instagram.com https://www.facebook.com; img-src 'self' data: https:; connect-src 'self' https://oauth2.googleapis.com https://www.googleapis.com; style-src 'self' 'unsafe-inline';";

export function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", CSP_HEADER_VALUE);
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function jsonResponse(data: unknown, status = 200): Response {
  return applySecurityHeaders(
    new Response(JSON.stringify(data), {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    })
  );
}

export function htmlResponse(html: string, status = 200, cacheControl = "public, max-age=30"): Response {
  return applySecurityHeaders(
    new Response(html, {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": cacheControl,
      },
    })
  );
}

export function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizePlainText(input: unknown, maxLength = 2000): string {
  if (typeof input !== "string") return "";
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, maxLength);
}

export function isValidGoogleMapsUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "maps.app.goo.gl" ||
      ((host === "www.google.com" || host === "google.com") && parsed.pathname.startsWith("/maps"))
    );
  } catch {
    return false;
  }
}

export function isAllowedExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function getClientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "0.0.0.0"
  );
}

export async function computeVisitorHash(request: Request): Promise<string> {
  const ip = getClientIp(request);
  const ua = request.headers.get("User-Agent") || "unknown";
  const lang = request.headers.get("Accept-Language") || "";
  return sha256Hex(`${ip}|${ua}|${lang}`);
}

export function parseSessionPayloadUnsafe(request: Request): { uid?: string; email?: string } | null {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)dc_sso_session=([^;]+)/);
  if (!match) return null;
  try {
    const raw = decodeURIComponent(match[1]).split(".")[0];
    const padded = raw.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (raw.length % 4)) % 4);
    return JSON.parse(atob(padded)) as { uid?: string; email?: string };
  } catch {
    return null;
  }
}
