export function nowIso(): string {
  return new Date().toISOString();
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeTextForFilter(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function logStructured(level: "info" | "warn" | "error", message: string, data?: Record<string, unknown>): void {
  const entry = JSON.stringify({
    level,
    message,
    service: "digital-card-public",
    timestamp: new Date().toISOString(),
    ...(data || {}),
  });
  if (level === "error") console.error(entry);
  else if (level === "warn") console.warn(entry);
  else console.log(entry);
}
