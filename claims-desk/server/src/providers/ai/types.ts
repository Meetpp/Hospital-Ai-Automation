export interface PaperFile {
  data: Buffer;
  mimeType: string;
  /** Only used by the fake AI, to pick test answers. Real AIs never see it. */
  fileName?: string;
  /** The type staff chose, used by the fake AI only. */
  typeHint?: string;
}

import type { FinalClaimFacts, FollowUpFacts, PaFacts } from './schema.js';

export interface AiProvider {
  /** Returns the AI's raw answer. The caller checks it with ReadResultSchema; it is never trusted as is. */
  readDocument(file: PaperFile): Promise<unknown>;
  /** Returns the AI's raw answer, checked with PaEmailSchema by the caller. */
  writePaEmail(facts: PaFacts): Promise<unknown>;
  /** Read the insurer's reply (a file or pasted text). Raw answer, checked with ReplyResultSchema by the caller. */
  readReply(input: { file?: PaperFile; text?: string }): Promise<unknown>;
  /** Write an answer to an insurer's question, or a request for a higher amount. Raw answer, checked with PaEmailSchema by the caller. */
  writeFollowUp(facts: FollowUpFacts): Promise<unknown>;
  /** Write the final claim email after discharge. Raw answer, checked with PaEmailSchema by the caller. */
  writeFinalClaim(facts: FinalClaimFacts): Promise<unknown>;
}
