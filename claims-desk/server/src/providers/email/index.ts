import { randomUUID } from 'node:crypto';
import { config } from '../../config.js';

export interface OutgoingEmail {
  to: string;
  subject: string;
  body: string;
  idempotencyKey: string;
}

export interface EmailProvider {
  send(email: OutgoingEmail): Promise<{ providerId: string }>;
}

/** Sends nothing. The message is already saved in the database; this only gives it an id. */
export class FakeEmailProvider implements EmailProvider {
  async send(): Promise<{ providerId: string }> {
    return { providerId: `fake-${randomUUID()}` };
  }
}

/** The only place that picks how email is sent. Gmail or Microsoft 365 come later, with the same interface. */
export function getEmailProvider(): EmailProvider {
  if (config.EMAIL_MODE !== 'fake') throw new Error('Real email is not connected yet. Use EMAIL_MODE=fake.');
  return new FakeEmailProvider();
}
