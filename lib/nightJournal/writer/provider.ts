import "server-only";
import Anthropic from "@anthropic-ai/sdk";

// Journal de la nuit, Lot 1b : abstraction du fournisseur de modèle. Un seul
// fournisseur est livré (Anthropic) ; un autre n'aurait qu'à implémenter
// `JournalLlmProvider`. Un fournisseur ne lève jamais : tout est un résultat.

export const DEFAULT_JOURNAL_MODEL = "claude-haiku-5-5";

/** Modèle du Journal : `JOURNAL_LLM_MODEL` si défini, sinon Haiku 5.5. */
export function journalModelFromEnv(): string {
  return process.env.JOURNAL_LLM_MODEL?.trim() || DEFAULT_JOURNAL_MODEL;
}

export type LlmRequest = {
  system: string;
  user: string;
  maxTokens: number;
  /** JSON Schema de la sortie (sortie structurée). */
  jsonSchema: Record<string, unknown>;
  timeoutMs: number;
};

export type LlmUsage = { input: number; output: number; cacheRead: number; cacheWrite: number };

export type LlmResponse =
  | { ok: true; text: string; usage: LlmUsage; model: string; stopReason: string | null; requestId: string | null }
  | {
      ok: false;
      kind: "api_error" | "timeout" | "refusal" | "max_tokens" | "no_key";
      message: string;
      retriable: boolean;
      retryAfterMs?: number;
      httpStatus?: number;
      requestId?: string | null;
      /** Présent quand l'API a répondu (tokens facturés malgré l'échec). */
      usage?: LlmUsage;
    };

export interface JournalLlmProvider {
  readonly name: string;
  readonly model: string;
  complete(req: LlmRequest): Promise<LlmResponse>;
}

// ── Anthropic ────────────────────────────────────────────────────────────────

/** Sous-ensemble de la réponse du SDK dont on se sert (injectable en test). */
export type AnthropicResponseLike = {
  content: Array<{ type: string; text?: string }>;
  stop_reason: string | null;
  model?: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  };
  _request_id?: string | null;
};

export type AnthropicCreateFn = (
  params: Record<string, unknown>,
  options: { timeout: number },
) => Promise<AnthropicResponseLike>;

let cachedClient: Anthropic | null = null;

function defaultCreate(): AnthropicCreateFn | null {
  if (!cachedClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return null;
    cachedClient = new Anthropic({ apiKey, maxRetries: 0 });
  }
  const client = cachedClient;
  return (params, options) =>
    client.messages.create(
      { ...params, stream: false } as unknown as Anthropic.MessageCreateParamsNonStreaming,
      options,
    ) as unknown as Promise<AnthropicResponseLike>;
}

/** `additionalProperties: false` partout (exigé par la sortie structurée). */
export function strictSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const s = schema as { type?: string; properties?: Record<string, Record<string, unknown>>; items?: Record<string, unknown> };
  if (s.type === "object" && s.properties) {
    return {
      ...schema,
      additionalProperties: false,
      properties: Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, strictSchema(v)])),
    };
  }
  if (s.type === "array" && s.items) return { ...schema, items: strictSchema(s.items) };
  return schema;
}

const RETRIABLE_HTTP = new Set([408, 409, 429, 529]);

function retryAfterMs(headers: unknown): number | undefined {
  try {
    const raw = (headers as { get?: (n: string) => string | null } | null)?.get?.("retry-after");
    const seconds = Number(raw);
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : undefined;
  } catch {
    return undefined;
  }
}

export function createAnthropicProvider(opts: { model?: string; create?: AnthropicCreateFn } = {}): JournalLlmProvider {
  const model = opts.model ?? journalModelFromEnv();
  return {
    name: "anthropic",
    model,
    async complete(req) {
      const create = opts.create ?? defaultCreate();
      if (!create) {
        return { ok: false, kind: "no_key", message: "ANTHROPIC_API_KEY absente", retriable: false };
      }
      // Pas de temperature/top_p/top_k (400 sur la génération 5.x), pas de réflexion.
      const params: Record<string, unknown> = {
        model,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: "user", content: req.user }],
        output_config: { format: { type: "json_schema", schema: strictSchema(req.jsonSchema) } },
      };
      let res: AnthropicResponseLike;
      try {
        res = await create(params, { timeout: req.timeoutMs });
      } catch (err) {
        const status = (err as { status?: unknown } | null)?.status;
        const httpStatus = typeof status === "number" ? status : undefined;
        const timeout = err instanceof Anthropic.APIConnectionTimeoutError;
        return {
          ok: false,
          kind: timeout ? "timeout" : "api_error",
          message: err instanceof Error ? err.message : String(err),
          retriable: timeout || httpStatus === undefined || RETRIABLE_HTTP.has(httpStatus) || httpStatus >= 500,
          retryAfterMs: retryAfterMs((err as { headers?: unknown } | null)?.headers),
          httpStatus,
          requestId: ((err as { requestID?: string | null } | null)?.requestID ?? null) || null,
        };
      }
      const usage: LlmUsage = {
        input: res.usage.input_tokens,
        output: res.usage.output_tokens,
        cacheRead: res.usage.cache_read_input_tokens ?? 0,
        cacheWrite: res.usage.cache_creation_input_tokens ?? 0,
      };
      const requestId = res._request_id ?? null;
      if (res.stop_reason === "refusal") {
        return { ok: false, kind: "refusal", message: "refus du modèle", retriable: false, usage, requestId };
      }
      if (res.stop_reason === "max_tokens" || res.stop_reason === "model_context_window_exceeded") {
        return { ok: false, kind: "max_tokens", message: "sortie tronquée", retriable: false, usage, requestId };
      }
      const text = res.content
        .filter((b) => b.type === "text" && typeof b.text === "string")
        .map((b) => b.text as string)
        .join("");
      return { ok: true, text, usage, model: res.model || model, stopReason: res.stop_reason, requestId };
    },
  };
}
