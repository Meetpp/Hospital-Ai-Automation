import { config } from '../../config.js';
import { FakePolicyProvider } from './fakePolicyProvider.js';
import type { PolicyProvider } from './types.js';

export type { PolicyProvider, PolicyResult, PolicySearch } from './types.js';

/** The only place that picks the policy source. Eka Care will be a second class with the same interface. */
export function getPolicyProvider(): PolicyProvider {
  if (config.POLICY_MODE === 'eka') throw new Error('Eka Care is not connected yet. Use POLICY_MODE=fake.');
  return new FakePolicyProvider();
}
