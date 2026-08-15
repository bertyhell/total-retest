import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../config/app-config';

/**
 * A minimal OpenAI-compatible client.
 *
 * Hand-rolled rather than pulling in a vendor SDK, because the point is that
 * the endpoint is *pluggable*: Ollama, vLLM, llama.cpp's server, LM Studio and
 * the hosted providers all speak this shape, and two endpoints is not enough
 * surface to justify a dependency that might assume one of them.
 */
@Injectable()
export class AiClient {
  private readonly logger = new Logger(AiClient.name);

  constructor(private readonly config: AppConfig) {}

  get enabled(): boolean {
    return this.config.aiEnabled;
  }

  /**
   * Embed a flow signature.
   *
   * Returns null rather than throwing when the model is unreachable: AI triage
   * is an optional accelerant, and an unavailable model must degrade to manual
   * promotion rather than block recording.
   */
  async embed(text: string): Promise<number[] | null> {
    if (!this.config.ai.baseUrl) return null;

    try {
      const response = await this.post('/embeddings', {
        model: this.config.ai.embedModel,
        input: text,
      });
      const vector = (response as { data?: { embedding?: number[] }[] }).data?.[0]?.embedding;
      return Array.isArray(vector) && vector.length > 0 ? vector : null;
    } catch (error) {
      this.logger.warn(`Embedding failed: ${describe(error)}`);
      return null;
    }
  }

  /**
   * Ask the chat model for a JSON answer matching `shape`.
   *
   * `response_format: json_object` is requested but not relied on — support
   * varies by server — so the result is also scraped for the first JSON object
   * in case the model wrapped it in prose or a code fence.
   */
  async json<T>(prompt: string, system: string): Promise<{ value: T; raw: string } | null> {
    if (!this.config.ai.baseUrl) return null;

    try {
      const response = await this.post('/chat/completions', {
        model: this.config.ai.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        // Deterministic output: the same session must not be judged a duplicate
        // on Tuesday and novel on Wednesday.
        temperature: 0,
        response_format: { type: 'json_object' },
      });

      const raw =
        (response as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message
          ?.content ?? '';
      const parsed = extractJson(raw);
      return parsed === null ? null : { value: parsed as T, raw };
    } catch (error) {
      this.logger.warn(`Chat completion failed: ${describe(error)}`);
      return null;
    }
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    const controller = new AbortController();
    // A local model on CPU is slow but not unbounded; past this something is
    // wrong and triage should give up rather than hold a request open.
    const timeout = setTimeout(() => controller.abort(), 120_000);

    try {
      const response = await fetch(`${this.config.ai.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.config.ai.apiKey ? { authorization: `Bearer ${this.config.ai.apiKey}` } : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`${response.status} ${await response.text().then((t) => t.slice(0, 200))}`);
      }
      return await response.json();
    } finally {
      clearTimeout(timeout);
    }
  }
}

/**
 * Pull the first JSON object out of a model response.
 *
 * Smaller models routinely wrap valid JSON in a ```json fence or a sentence of
 * explanation, even when told not to. Recovering it is cheaper than failing
 * the whole triage over formatting.
 */
function extractJson(raw: string): unknown | null {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // fall through
  }

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  try {
    return JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return null;
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    return error.name === 'AbortError' ? 'timed out' : error.message;
  }
  return String(error);
}
