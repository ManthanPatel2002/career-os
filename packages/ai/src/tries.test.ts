import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { LlmRouter, type ProviderConfig } from './index';

/** Fault 7 of docs/AI_RESEARCHER_PLAN.md: one question may cost at most two requests, and "too many requests" is not asked again at once. */
const cfg: ProviderConfig = { id: 'one', kind: 'openai_compatible', label: 'One', baseUrl: 'https://ai.example.com/v1', apiKey: 'k', model: 'm', enabled: true, allowPersonalData: true, temperature: 0, maxTokens: 100, timeoutMs: 5000, inputCostPerMTok: 0, outputCostPerMTok: 0 };
const ask = { task: 'chat', messages: [{ role: 'user' as const, content: 'x' }], containsPersonalData: false };
const answer = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

describe('fault 7: tries', () => {
  it('asks at most twice when a service is broken', async () => {
    const f = vi.fn(async () => answer(503, { error: 'down' }));
    await expect(new LlmRouter([cfg], {}, undefined, f as never).chat(ask)).rejects.toThrow();
    expect(f.mock.calls.length).toBeLessThanOrEqual(2);
  });
  it('asks at most twice when the answers have the wrong form and the service is broken in between', async () => {
    let n = 0;
    const f = vi.fn(async () => (n++ % 2 ? answer(200, { choices: [{ message: { content: 'no json' } }] }) : answer(503, {})));
    await expect(new LlmRouter([cfg], {}, undefined, f as never).structured(ask, z.object({ a: z.number() }))).rejects.toThrow();
    expect(f.mock.calls.length).toBeLessThanOrEqual(2);
  });
  it('does not ask again at once after "too many requests"', async () => {
    const f = vi.fn(async () => answer(429, { error: 'slow down' }));
    await expect(new LlmRouter([cfg], {}, undefined, f as never).chat(ask)).rejects.toThrow();
    expect(f).toHaveBeenCalledTimes(1);
  });
});
