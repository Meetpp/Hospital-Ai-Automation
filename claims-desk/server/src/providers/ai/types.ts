export interface PaperFile {
  data: Buffer;
  mimeType: string;
  /** Only used by the fake AI, to pick test answers. Real AIs never see it. */
  fileName?: string;
  /** The type staff chose, used by the fake AI only. */
  typeHint?: string;
}

import type { PaFacts } from './schema.js';

export interface AiProvider {
  /** Returns the AI's raw answer. The caller checks it with ReadResultSchema; it is never trusted as is. */
  readDocument(file: PaperFile): Promise<unknown>;
  /** Returns the AI's raw answer, checked with PaEmailSchema by the caller. */
  writePaEmail(facts: PaFacts): Promise<unknown>;
}
