/** Boş / HTML body'de patlamayan JSON okuma. */
export async function readJsonBody<T = unknown>(
  res: Response
): Promise<T | null> {
  const text = await res.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function jsonErrorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === "object" && "error" in data) {
    const e = (data as { error: unknown }).error;
    if (typeof e === "string" && e.trim()) return e;
  }
  return fallback;
}

/** !ok veya boş/geçersiz body → Error (Türkçe mesaj). */
export async function expectJson<T>(
  res: Response,
  fallback = "İstek başarısız"
): Promise<T> {
  const data = await readJsonBody<T>(res);
  if (!res.ok) throw new Error(jsonErrorMessage(data, fallback));
  if (data === null) throw new Error(fallback);
  return data;
}
