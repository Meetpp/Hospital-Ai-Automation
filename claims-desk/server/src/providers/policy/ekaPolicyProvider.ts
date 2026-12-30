import { config } from '../../config.js';
import type { PolicyProvider, PolicyResult, PolicySearch } from './types.js';

/**
 * Live policy lookup through Eka Care's NHCX APIs (developer.eka.care, read 2026-12-30):
 *   1. POST /connect-auth/v1/account/login            client_id + client_secret → access_token
 *   2. POST /abdm/nhcx/v1/policies/search              by MobileNo or MemberId
 *   3. GET  /abdm/nhcx/v1/payers                       participant_code (= payer_id) → payer name
 *   4. POST /abdm/nhcx/v1/policies/{policyId}/eligibility   in force? wallet balance (cover left)
 * Eka does not return validity dates, holder name, room rent limit or co-pay: they stay null (not known),
 * and the fixed checks never show a null as OK. Keys stay on the server; logs show only HTTP statuses.
 */

interface EkaPolicy { policy_id: number; payer_id: string; product_id?: string; product_name?: string; member_id?: string }
interface EkaPayer { participant_code: string; name: string }
interface EkaEligibility { policy_in_force?: boolean; wallet_balance?: number; cached?: boolean; request_id?: string }

const MAX_POLICIES = 10;
const PAYERS_TTL_MS = 60 * 60 * 1000;

export class EkaApiError extends Error {}

export class EkaPolicyProvider implements PolicyProvider {
  private static token: { value: string; until: number } | null = null;
  private static payers: { byCode: Map<string, string>; until: number } | null = null;

  constructor(private readonly fetchFn: typeof fetch = fetch) {}

  /** For tests: forget the cached token and payer list. */
  static reset() {
    EkaPolicyProvider.token = null;
    EkaPolicyProvider.payers = null;
  }

  private async login(): Promise<string> {
    const t = EkaPolicyProvider.token;
    if (t && t.until > Date.now()) return t.value;
    const res = await this.fetchFn(`${config.EKA_BASE_URL}/connect-auth/v1/account/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: config.EKA_CLIENT_ID, client_secret: config.EKA_CLIENT_SECRET }),
    });
    if (!res.ok) throw new EkaApiError(`Eka Care login failed (HTTP ${res.status}). Check EKA_CLIENT_ID and EKA_CLIENT_SECRET.`);
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new EkaApiError('Eka Care login gave no access token.');
    // Renew a minute early; if no lifetime is given, assume 10 minutes.
    EkaPolicyProvider.token = { value: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 600) - 60) * 1000 };
    return body.access_token;
  }

  /** One API call. On 401 the token has expired: log in again once. */
  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown, retried = false): Promise<T> {
    const token = await this.login();
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (config.EKA_HIP_ID) headers['X-Hip-Id'] = config.EKA_HIP_ID;
    const res = await this.fetchFn(`${config.EKA_BASE_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 401 && !retried) {
      EkaPolicyProvider.token = null;
      return this.call<T>(method, path, body, true);
    }
    if (!res.ok) {
      console.error(`Eka Care ${method} ${path.split('?')[0].replace(/\d+/g, ':id')} failed: HTTP ${res.status}`);
      throw new EkaApiError(res.status >= 500 ? 'Eka Care is not answering right now. Try again, or type the policy in by hand.' : `Eka Care refused the request (HTTP ${res.status}).`);
    }
    return (await res.json()) as T;
  }

  private async payerNames(): Promise<Map<string, string>> {
    const p = EkaPolicyProvider.payers;
    if (p && p.until > Date.now()) return p.byCode;
    const lists = await Promise.all(['PRIVATE', 'GOVT'].map((t) => this.call<EkaPayer[] | null>('GET', `/abdm/nhcx/v1/payers?schemeType=${t}`)));
    const byCode = new Map(lists.flatMap((l) => l ?? []).map((x) => [x.participant_code, x.name] as const));
    EkaPolicyProvider.payers = { byCode, until: Date.now() + PAYERS_TTL_MS };
    return byCode;
  }

  async search({ type, value }: PolicySearch): Promise<PolicyResult[]> {
    const found = (await this.call<EkaPolicy[] | null>('POST', '/abdm/nhcx/v1/policies/search', {
      identifier_type: type === 'MOBILE' ? 'MobileNo' : 'MemberId',
      identifier_value: value.trim(),
    })) ?? [];
    if (found.length === 0) return [];
    const names = await this.payerNames().catch(() => new Map<string, string>()); // a name is nice to have; never block on it

    return Promise.all(found.slice(0, MAX_POLICIES).map(async (p): Promise<PolicyResult> => {
      let elig: EkaEligibility | null = null;
      try {
        elig = await this.call<EkaEligibility>('POST', `/abdm/nhcx/v1/policies/${encodeURIComponent(String(p.policy_id))}/eligibility`);
      } catch {
        elig = null; // shown as "not known", never as OK
      }
      // cached=false with a request_id means the insurer has not answered yet: not known.
      const answered = elig && !(elig.cached === false && elig.request_id && elig.policy_in_force === undefined);
      return {
        insurer: names.get(p.payer_id) ?? null,
        tpa: null,
        memberId: p.member_id ?? null,
        holderName: null,
        validFrom: null,
        validUntil: null,
        coverLeft: answered && typeof elig!.wallet_balance === 'number' ? Math.floor(elig!.wallet_balance) : null,
        roomRentLimit: null,
        coPayPercent: null,
        inForce: answered && typeof elig!.policy_in_force === 'boolean' ? elig!.policy_in_force : null,
        productName: p.product_name ?? null,
        payerId: p.payer_id ?? null,
        externalId: String(p.policy_id),
        source: 'EKA',
      };
    }));
  }
}
