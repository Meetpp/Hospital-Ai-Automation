import { config } from '../../config.js';
import { EkaPolicyProvider } from './ekaPolicyProvider.js';
import { FakePolicyProvider } from './fakePolicyProvider.js';
import type { PolicyProvider } from './types.js';

export type { PolicyProvider, PolicyResult, PolicySearch } from './types.js';

/** The only place that picks the policy source: POLICY_MODE=fake (made-up policies) or eka (live, through Eka Care NHCX). */
export function getPolicyProvider(): PolicyProvider {
  return config.POLICY_MODE === 'eka' ? new EkaPolicyProvider() : new FakePolicyProvider();
}
