import { config } from '../../config.js';
import { FakeAiProvider } from './fakeAiProvider.js';
import { GeminiAiProvider } from './geminiAiProvider.js';
import type { AiProvider } from './types.js';

export type { AiProvider, PaperFile } from './types.js';

let override: AiProvider | null = null;
/** For tests only: swap in a different AI. */
export const setAiProviderForTests = (p: AiProvider | null) => {
  override = p;
};

/** The only place that picks the AI: AI_MODE=fake (test answers, no key) or gemini. */
export function getAiProvider(): AiProvider {
  if (override) return override;
  return config.AI_MODE === 'gemini' ? new GeminiAiProvider() : new FakeAiProvider();
}
