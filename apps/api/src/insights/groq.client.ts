import { Inject, Injectable, Logger } from '@nestjs/common';
import type { z } from 'zod';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

// Every prompt starts from this: the model is handed the facts and only puts them into words
const HOUSE_RULES = `You write for LeagueForge, a live sports player auction.
Use only the facts in the user message. Never invent statistics, prices, ratings or events.
Write plain, confident British English, like a broadcast commentator. No emoji, no hashtags.
Always answer with a single JSON object in exactly the shape asked for.`;

export interface GroqRequest {
  // The quick model, for lines written while bidding goes on
  fast?: boolean;
  task: string;
  facts: unknown;
  timeoutMs: number;
  maxTokens: number;
}

// The only door to Groq. It never throws: without a key, after a timeout, while Groq asks us to
// slow down, or when the answer is not the shape asked for, it returns null and the caller uses
// its own plain sentences, so nothing in the auction ever waits on or depends on the model.
@Injectable()
export class GroqClient {
  private readonly logger = new Logger(GroqClient.name);
  // Set when Groq answers 429, so a busy free key is left alone until it has room again
  private quietUntil = 0;

  constructor(@Inject(ENV) private readonly env: Env) {}

  get enabled(): boolean {
    return Boolean(this.env.GROQ_API_KEY);
  }

  async json<T>(schema: z.ZodType<T>, request: GroqRequest): Promise<T | null> {
    const key = this.env.GROQ_API_KEY;
    if (!key || Date.now() < this.quietUntil) return null;
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(request.timeoutMs),
        body: JSON.stringify({
          model: request.fast ? this.env.GROQ_FAST_MODEL : this.env.GROQ_MODEL,
          messages: [
            { role: 'system', content: `${HOUSE_RULES}\n\n${request.task}` },
            { role: 'user', content: JSON.stringify(request.facts) },
          ],
          response_format: { type: 'json_object' },
          reasoning_effort: 'low',
          temperature: 0.7,
          max_completion_tokens: request.maxTokens,
        }),
      });
      if (response.status === 429) {
        const wait = Number(response.headers.get('retry-after')) || 30;
        this.quietUntil = Date.now() + wait * 1000;
        this.logger.warn(`Groq is rate limiting this key; pausing for ${wait}s`);
        return null;
      }
      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).slice(0, 300);
        this.logger.warn(`Groq answered ${response.status}: ${detail}`);
        return null;
      }
      const body = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = body.choices?.[0]?.message?.content;
      if (!content) return null;
      const parsed = schema.safeParse(JSON.parse(content));
      if (!parsed.success) {
        this.logger.warn(`Groq's answer was not the expected shape: ${parsed.error.message}`);
        return null;
      }
      return parsed.data;
    } catch (error) {
      this.logger.warn(`Groq call failed: ${(error as Error).message}`);
      return null;
    }
  }
}
