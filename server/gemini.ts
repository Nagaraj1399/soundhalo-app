import { GoogleGenAI } from '@google/genai';

export const DEFAULT_GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'] as const;
export const FIRST_TRY_TIMEOUT_MS = 12_000;
export const NEXT_TRY_TIMEOUT_MS = 20_000;

export type ThinkingLevel = 'minimal' | 'low';

export interface GeminiClientLike {
  interactions: {
    create: (
      params: Record<string, unknown>,
      options?: { signal?: AbortSignal; timeout?: number; maxRetries?: number },
    ) => Promise<{ output_text?: string }>;
  };
}

export interface GeminiCallParams {
  apiKey: string;
  tag: string;
  systemInstruction: string;
  input: unknown;
  responseFormat: {
    type: 'text';
    mime_type: 'application/json';
    schema: Record<string, unknown>;
  };
  /** Optional overrides for deterministic unit tests. */
  client?: GeminiClientLike;
  models?: string[];
  timeoutsMs?: number[];
  logger?: (line: string) => void;
}

export interface GeminiCallResult {
  outputText: string;
  model: string;
  ms: number;
}

/** Builds ordered unique model list: env GEMINI_MODEL (if set), then gemini-3.5-flash-lite, then gemini-3.8-flash. */
export function resolveGeminiModels(envModel = process.env.GEMINI_MODEL): string[] {
  const out: string[] = [];
  const add = (m: string | undefined) => {
    const clean = m?.trim();
    if (clean && !out.includes(clean)) out.push(clean);
  };
  add(envModel);
  for (const m of DEFAULT_GEMINI_MODELS) add(m);
  return out;
}

/** Lowest thinking_level accepted by each model family ('minimal' where supported, 'low' otherwise). */
export function lowestThinkingLevel(model: string): ThinkingLevel {
  const m = model.toLowerCase();
  if (m.includes('3.8-flash') || m.startsWith('gemini-4-')) return 'low';
  return 'minimal';
}

function errorStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const rec = err as { status?: unknown; code?: unknown; response?: { status?: unknown } };
  if (typeof rec.status === 'number') return rec.status;
  if (typeof rec.response?.status === 'number') return rec.response.status;
  if (typeof rec.code === 'number') return rec.code;
  return null;
}

function isAbortOrTimeout(err: unknown, timedOut: boolean): boolean {
  if (timedOut) return true;
  if (!err || typeof err !== 'object') return false;
  const name = String((err as { name?: unknown }).name ?? '');
  const msg = String((err as { message?: unknown }).message ?? '');
  return (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    name === 'APIUserAbortError' ||
    name === 'APIConnectionTimeoutError' ||
    /timed out|aborted/i.test(msg)
  );
}

function isThinkingRejected(err: unknown): boolean {
  const status = errorStatus(err);
  if (status !== 400) return false;
  const msg = String((err as { message?: unknown })?.message ?? '');
  return /thinking/i.test(msg);
}

function shouldFallback(err: unknown, timedOut: boolean): boolean {
  if (isAbortOrTimeout(err, timedOut)) return true;
  const status = errorStatus(err);
  return status === 404 || status === 429 || (status !== null && status >= 500 && status < 600);
}

const clients = new Map<string, GoogleGenAI>();
function getClient(apiKey: string): GeminiClientLike {
  let ai = clients.get(apiKey);
  if (!ai) {
    if (clients.size > 16) clients.clear();
    ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    clients.set(apiKey, ai);
  }
  return ai as unknown as GeminiClientLike;
}

async function runAttempt(
  client: GeminiClientLike,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<{ output_text?: string }> {
  const ac = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      ac.abort();
      const err = new Error(`Gemini request timed out after ${timeoutMs} ms`);
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      client.interactions.create(body, {
        signal: ac.signal,
        timeout: timeoutMs,
        maxRetries: 0,
      }),
      timeoutPromise,
    ]);
  } catch (err) {
    if (timedOut) {
      const te = new Error(`Gemini request timed out after ${timeoutMs} ms`);
      te.name = 'TimeoutError';
      throw te;
    }
    throw err;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Shared server-side Gemini helper used by every AI route.
 * - Tries env GEMINI_MODEL (if set), then gemini-3.5-flash-lite, then gemini-3.8-flash.
 * - Enforces hard per-try timeouts (12 s first, 20 s next) with AbortController and maxRetries: 0.
 * - Uses the lowest thinking_level and retries the same model once without it if rejected with 400.
 * - Falls back to the next model on timeout, 404, 429, or 5xx.
 * - Always sets store: false and logs ONLY tag, model, ms, and status (never keys, images, or audio).
 */
export async function callGeminiJson(params: GeminiCallParams): Promise<GeminiCallResult> {
  const models = params.models && params.models.length > 0 ? params.models : resolveGeminiModels();
  const client = params.client ?? getClient(params.apiKey);
  const log = params.logger ?? ((line: string) => console.info(line));

  let lastErr: unknown = new Error('No Gemini models configured.');

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const timeoutMs = params.timeoutsMs?.[i] ?? (i === 0 ? FIRST_TRY_TIMEOUT_MS : NEXT_TRY_TIMEOUT_MS);
    const startMs = Date.now();

    const baseBody: Record<string, unknown> = {
      model,
      store: false,
      system_instruction: params.systemInstruction,
      input: params.input,
      response_format: params.responseFormat,
    };

    const withThinking: Record<string, unknown> = {
      ...baseBody,
      generation_config: { thinking_level: lowestThinkingLevel(model) },
    };

    try {
      let out: { output_text?: string };
      try {
        out = await runAttempt(client, withThinking, timeoutMs);
      } catch (firstErr) {
        if (!isThinkingRejected(firstErr)) throw firstErr;
        const remaining = Math.max(1000, timeoutMs - (Date.now() - startMs));
        out = await runAttempt(client, baseBody, remaining);
      }
      const ms = Date.now() - startMs;
      log(`[gemini:${params.tag}] model=${model} ms=${ms} status=ok`);
      return { outputText: out.output_text ?? '{}', model, ms };
    } catch (err) {
      lastErr = err;
      const ms = Date.now() - startMs;
      const timedOut = isAbortOrTimeout(err, false);
      const status = timedOut ? 'timeout' : String(errorStatus(err) ?? 'error');
      log(`[gemini:${params.tag}] model=${model} ms=${ms} status=${status}`);

      if (!shouldFallback(err, timedOut)) {
        throw err;
      }
    }
  }

  throw lastErr;
}
