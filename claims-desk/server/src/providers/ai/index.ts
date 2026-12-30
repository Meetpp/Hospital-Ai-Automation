import { config } from '../../config.js';
import { FakeAiProvider } from './fakeAiProvider.js';
import { GeminiAiProvider } from './geminiAiProvider.js';
import type { AiProvider } from './types.js';

export type { AiProvider, PaperFile } from './types.js';

let override: AiProvider | null = null;
/** For tests only: replace some AI methods; the rest come from the fake AI. */
export const setAiProviderForTests = (p: Partial<AiProvider> | null) => {
  if (!p) return void (override = null);
  const fake = new FakeAiProvider();
  override = {
    readDocument: p.readDocument ?? ((f) => fake.readDocument(f)),
    writePaEmail: p.writePaEmail ?? ((f) => fake.writePaEmail(f)),
    readReply: p.readReply ?? ((i) => fake.readReply(i)),
    writeFollowUp: p.writeFollowUp ?? ((f) => fake.writeFollowUp(f)),
    writeFinalClaim: p.writeFinalClaim ?? ((f) => fake.writeFinalClaim(f)),
  };
};

/** The only place that picks the AI: AI_MODE=fake (test answers, no key) or gemini. */
export function getAiProvider(): AiProvider {
  if (override) return override;
  return config.AI_MODE === 'gemini' ? new GeminiAiProvider() : new FakeAiProvider();
}
