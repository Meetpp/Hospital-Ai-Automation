import { describe, it, expect, beforeEach } from 'vitest';
import { EkaPolicyProvider } from '../src/providers/policy/ekaPolicyProvider';
import { checkPolicy } from '../src/rules/policyChecks';

// Offline: a pretend Eka Care server. No network, no real credentials.
type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
function fakeEka(opts: { policies?: unknown; eligibility?: (id: string) => { status: number; body?: unknown }; firstCallStatus?: number } = {}) {
  const calls: Call[] = [];
  let logins = 0;
  let first = true;
  const fn = (async (url: string, init: RequestInit) => {
    const call = { url, method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/connect-auth/v1/account/login')) { logins++; return json(200, { access_token: `token-${logins}`, expires_in: 1800 }); }
    if (first && opts.firstCallStatus) { first = false; return json(opts.firstCallStatus, { error: 'expired' }); }
    if (url.endsWith('/abdm/nhcx/v1/policies/search')) return json(200, opts.policies ?? []);
    if (url.includes('/abdm/nhcx/v1/payers')) return json(200, url.includes('PRIVATE') ? [{ participant_code: 'payer-77', name: 'Sample Health Insurance Ltd', scheme_type: 'PRIVATE' }] : []);
    const m = url.match(/policies\/(\d+)\/eligibility$/);
    if (m) { const r = opts.eligibility?.(m[1]) ?? { status: 200, body: { policy_in_force: true, wallet_balance: 250000.5, cached: true } }; return json(r.status, r.body ?? {}); }
    return json(404, { error: 'unknown path' });
  }) as unknown as typeof fetch;
  return { fn, calls, logins: () => logins };
}

beforeEach(() => EkaPolicyProvider.reset());

describe('B6: live policy lookup through Eka Care (offline)', () => {
  it('logs in, searches by mobile, names the insurer and checks eligibility', async () => {
    const eka = fakeEka({ policies: [{ policy_id: 101, payer_id: 'payer-77', product_name: 'Family Health Plan', member_id: 'MEM-1' }] });
    const [p] = await new EkaPolicyProvider(eka.fn).search({ type: 'MOBILE', value: ' 9000000001 ' });
    expect(p).toMatchObject({
      source: 'EKA', memberId: 'MEM-1', insurer: 'Sample Health Insurance Ltd', productName: 'Family Health Plan', payerId: 'payer-77', externalId: '101',
      inForce: true, coverLeft: 250000, holderName: null, validUntil: null, roomRentLimit: null,
    });
    const search = eka.calls.find((c) => c.url.endsWith('/policies/search'))!;
    expect(search.url).toBe('https://api.dev.eka.care/abdm/nhcx/v1/policies/search'); // sandbox by default
    expect(search.body).toEqual({ identifier_type: 'MobileNo', identifier_value: '9000000001' });
    expect(search.headers.Authorization).toBe('Bearer token-1');
  });

  it('searches by member ID, and returns nothing when Eka finds nothing', async () => {
    const eka = fakeEka({ policies: null });
    expect(await new EkaPolicyProvider(eka.fn).search({ type: 'MEMBER_ID', value: 'MEM-9' })).toEqual([]);
    expect(eka.calls.find((c) => c.url.endsWith('/policies/search'))!.body).toEqual({ identifier_type: 'MemberId', identifier_value: 'MEM-9' });
  });

  it('an eligibility answer that is still pending, or failed, is "not known", never OK', async () => {
    const eka = fakeEka({
      policies: [{ policy_id: 1, payer_id: 'x', member_id: 'A' }, { policy_id: 2, payer_id: 'x', member_id: 'B' }],
      eligibility: (id) => (id === '1' ? { status: 200, body: { cached: false, request_id: 'req-1' } } : { status: 503 }),
    });
    const [a, b] = await new EkaPolicyProvider(eka.fn).search({ type: 'MOBILE', value: '9000000001' });
    expect([a.inForce, a.coverLeft, a.insurer]).toEqual([null, null, null]);
    expect([b.inForce, b.coverLeft]).toEqual([null, null]);
  });

  it('logs in again once when the token has expired (401), and reuses the token otherwise', async () => {
    const eka = fakeEka({ policies: [], firstCallStatus: 401 });
    const provider = new EkaPolicyProvider(eka.fn);
    await provider.search({ type: 'MOBILE', value: '9000000001' });
    expect(eka.logins()).toBe(2);
    await provider.search({ type: 'MOBILE', value: '9000000001' });
    expect(eka.logins()).toBe(2);
  });

  it('a server error gives a message staff can act on, and never shows the secret', async () => {
    const eka = fakeEka({ firstCallStatus: 500 });
    await expect(new EkaPolicyProvider(eka.fn).search({ type: 'MOBILE', value: '9000000001' })).rejects.toThrow('Eka Care is not answering right now. Try again, or type the policy in by hand.');
  });

  it('the insurer’s live answer drives the policy date check', () => {
    const base = { holderName: 'Neha Kapoor', validFrom: null, validUntil: null, coverLeft: null, roomRentLimit: null };
    const claim = { patientName: 'Neha Kapoor', expectedCost: null, roomRentPerDay: null, nameConfirmed: false };
    expect(checkPolicy({ ...base, inForce: false }, claim)[0]).toMatchObject({ level: 'BLOCK', message: 'The insurer says this policy is not in force. It cannot be used.' });
    expect(checkPolicy({ ...base, inForce: true }, claim)[0]).toMatchObject({ level: 'OK' });
    expect(checkPolicy({ ...base, inForce: null }, claim)[0].level).toBe('WARNING');
  });
});
