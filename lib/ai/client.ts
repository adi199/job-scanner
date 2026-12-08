// The AI call: Vercel AI Gateway through the AI SDK, answer shape enforced by the Zod schema.
// Note: this sends the resume and job text to Vercel and the model provider.
import {
  createGateway,
  GatewayAccessPolicyDeniedError,
  GatewayAuthenticationError,
  GatewayError,
  GatewayFailedDependencyError,
  GatewayForbiddenError,
} from '@ai-sdk/gateway';
import { generateText, NoObjectGeneratedError, Output } from 'ai';
import { z } from 'zod';
import { AI_CONFIG } from '../../config';
import type { GenerateObject } from '../match';

export type AIError =
  | 'no-api-key'
  | 'invalid-api-key'
  | 'ai-refused'
  | 'ai-out-of-credits'
  | 'ai-rate-limited'
  | 'ai-timeout'
  | 'ai-unreachable';

/** An AI failure the popup has a screen for. */
export class AICallError extends Error {
  constructor(
    readonly code: AIError,
    message: string,
  ) {
    super(message);
  }
}

/** Token counts and timings of recent calls, for benchmarking. */
export const aiStats: { inputTokens: number; outputTokens: number; reasoningTokens: number; secs: number }[] = [];

export function createGatewayAI(apiKey: string): GenerateObject {
  const gateway = createGateway({ apiKey });
  return async ({ schema, system, prompt }) => {
    const started = performance.now();
    try {
      const { output, usage } = await generateText({
        model: gateway(AI_CONFIG.model),
        // Not every model behind the gateway enforces the schema sent with the request, so spell it out too.
        system: withAnswerShape(system, schema),
        prompt,
        temperature: AI_CONFIG.temperature,
        seed: AI_CONFIG.seed,
        reasoning: AI_CONFIG.reasoning,
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(AI_CONFIG.timeoutMs),
        output: Output.object({ schema }),
      });
      aiStats.push({
        inputTokens: usage.inputTokens ?? 0,
        outputTokens: usage.outputTokens ?? 0,
        reasoningTokens: usage.outputTokenDetails?.reasoningTokens ?? 0,
        secs: (performance.now() - started) / 1000,
      });
      if (aiStats.length > 50) aiStats.shift();
      return schema.parse(output); // already validated by the SDK; parse narrows the type
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) throw explainBadAnswer(e);
      const cause = unwrap(e);
      const code = classify(cause);
      console.warn('AI Gateway call failed', code, cause);
      // Wrong answer shape and other unexpected failures surface as "Something went wrong".
      throw code ? new AICallError(code, describe(cause)) : e;
    }
  };
}

/** Checks a key by asking the gateway for the account's credit balance. */
export async function checkApiKey(
  apiKey: string,
): Promise<{ ok: true; balance: string } | { ok: false; error: AIError; detail: string }> {
  try {
    const credits = await createGateway({ apiKey }).getCredits();
    return { ok: true, balance: String(credits.balance) };
  } catch (e) {
    const cause = unwrap(e);
    console.warn('AI Gateway key check failed', cause);
    return { ok: false, error: classify(cause) ?? 'ai-unreachable', detail: describe(cause) };
  }
}

/** The AI SDK wraps errors after retries (RetryError.lastError) or as a cause; get the gateway's own error. */
function unwrap(e: unknown): unknown {
  let cur = e as { lastError?: unknown; cause?: unknown } | undefined;
  for (let i = 0; i < 4 && cur; i++) {
    if (cur instanceof GatewayError) return cur;
    const next = cur.lastError ?? cur.cause;
    if (!next) break;
    cur = next as typeof cur;
  }
  return e;
}

/** The gateway's message plus its status code, safe to show (never contains the key). */
function describe(e: unknown): string {
  const status = (e as { statusCode?: number })?.statusCode;
  const message = String((e as Error)?.message ?? e).slice(0, 300);
  return status ? `${status}: ${message}` : message;
}

function classify(e: unknown): AIError | null {
  const message = String((e as Error)?.message ?? e);
  const status = (e as { statusCode?: number })?.statusCode;
  // Only a real authentication failure means the key itself is wrong.
  if (e instanceof GatewayAuthenticationError || status === 401) return 'invalid-api-key';
  if (status === 402 || /insufficient (funds|credits)|out of credits/i.test(message)) return 'ai-out-of-credits';
  if (status === 429 || /rate limit|too many requests/i.test(message)) return 'ai-rate-limited';
  // Key is fine, but the gateway won't run this request (access policy, model not allowed for the account, …).
  if (
    e instanceof GatewayAccessPolicyDeniedError ||
    e instanceof GatewayForbiddenError ||
    e instanceof GatewayFailedDependencyError ||
    status === 403 ||
    status === 424
  ) {
    return 'ai-refused';
  }
  if ((e as Error)?.name === 'TimeoutError' || /signal timed out|timed out|timeout/i.test(message)) return 'ai-timeout';
  if (e instanceof GatewayError || status !== undefined || e instanceof TypeError) {
    return 'ai-unreachable';
  }
  return null;
}

/**
 * The model answered, but not in the required shape. Logs the raw answer in the worker console and
 * returns an error whose message says why: thinking tokens, a cut-off answer, or the first schema mismatch.
 */
function explainBadAnswer(e: NoObjectGeneratedError): Error {
  const output = e.usage?.outputTokens ?? 0;
  const reasoning = e.usage?.outputTokenDetails?.reasoningTokens ?? 0;
  const text = e.text ?? '';
  const issue = String((e.cause as Error)?.message ?? '')
    .replace(/\s+/g, ' ')
    .slice(0, 160);
  console.warn('AI answer did not match the schema', {
    finishReason: e.finishReason,
    usage: e.usage,
    schemaError: e.cause,
    rawAnswer: text,
  });
  const parts = [
    `Answer didn't match the expected shape (finish: ${e.finishReason ?? 'unknown'})`,
    `${output} output tokens, ${reasoning} of them thinking, ${text.length} characters of answer`,
    text.trimStart().startsWith('{') ? 'answer starts as JSON' : `answer starts: "${text.trimStart().slice(0, 40)}"`,
    issue && `first problem: ${issue}`,
  ];
  return new Error(parts.filter(Boolean).join('; '));
}

/** Adds the exact JSON shape to the instructions, for models that ignore the request's response schema. */
export function withAnswerShape(system: string, schema: z.ZodType): string {
  const { $schema: _drop, ...shape } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  return `${system}

Reply with ONLY one JSON object that matches this JSON Schema: the same field names, no other fields, no text before or after it.
${JSON.stringify(shape)}`;
}
