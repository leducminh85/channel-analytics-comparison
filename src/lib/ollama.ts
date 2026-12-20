// Local Ollama, used only to embed text with bge-m3 (videos once each, tag texts once each).
export const OLLAMA_URL = (process.env.OLLAMA_BASE_URL || process.env.OLLAMA_HOST || "http://localhost:11434").replace(/\/$/, "");
export const EMBED_MODEL = process.env.EMBED_OLLAMA_MODEL || "bge-m3";

export class OllamaUnavailableError extends Error {}

async function post(path: string, model: string, body: Record<string, unknown>, timeoutMs: number) {
  let response: Response;
  try {
    response = await fetch(`${OLLAMA_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({ model, keep_alive: "30m", ...body }),
    });
  } catch (error) {
    throw new OllamaUnavailableError(`Không kết nối được Ollama tại ${OLLAMA_URL}: ${(error as Error).message}`);
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 200);
    if (response.status === 404) throw new OllamaUnavailableError(`Ollama chưa có model ${model}. Chạy: ollama pull ${model}`);
    throw new Error(`Ollama lỗi ${response.status}: ${detail}`);
  }
  return response.json();
}

/** Unit-length embeddings, one per text. */
export async function embedTexts(texts: string[]): Promise<Float32Array[]> {
  if (!texts.length) return [];
  const result = await post("/api/embed", EMBED_MODEL, { input: texts }, 120000) as { embeddings?: number[][] };
  if (!result.embeddings || result.embeddings.length !== texts.length) throw new Error("Ollama không trả về embedding.");
  return result.embeddings.map(values => {
    const vector = Float32Array.from(values);
    let norm = 0;
    for (const value of vector) norm += value * value;
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < vector.length; i++) vector[i] /= norm;
    return vector;
  });
}
