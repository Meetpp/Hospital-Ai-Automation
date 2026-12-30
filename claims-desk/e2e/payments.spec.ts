import { test, expect, request as apiRequest } from '@playwright/test';
import { claimFinalSent } from './api';

// B4 on the real screens: a short payment shows as missing money, then the rest is paid and the claim is settled.
test('a short payment shows as missing money until the rest is paid', async ({ page }) => {
  const api = await apiRequest.newContext({ baseURL: 'http://127.0.0.1:4010' });
  const id = await claimFinalSent(api);
  await page.goto(`/#/claims/${id}`);
  await expect(page.locator('.patient-meta .badge')).toHaveText('Final sent');
  await expect(page.getByRole('heading', { name: 'Payment', exact: true })).toBeVisible();

  // 1. The insurer pays ₹80,000 and deducts two items
  const utr = `UTR${Date.now()}`;
  await page.getByLabel('Amount received (₹)').fill('80000');
  await page.getByLabel('Bank reference (UTR)').fill(utr);
  await page.getByRole('button', { name: '+ Add a deduction' }).click();
  await page.getByLabel('Deduction 1 reason').fill('Items the policy does not pay for');
  await page.getByLabel('Deduction 1 amount').fill('2500');
  await page.getByRole('button', { name: '+ Add a deduction' }).click();
  await page.getByLabel('Deduction 2 reason').fill('Medicines cut without reason');
  await page.getByLabel('Deduction 2 amount').fill('10000');
  await page.getByLabel('Deduction 2 action').selectOption({ label: 'Dispute: still owed' });
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('Paid short');
  await expect(page.locator('.money-missing')).toContainText('₹10,000');
  await expect(page.getByText('Collect ₹2,500 from the patient for the deductions.')).toBeVisible();
  await expect(page.getByLabel('Amount received (₹)')).toHaveValue(''); // a fresh form, so the payment is not entered twice

  // 2. It is on the Missing money page
  await page.getByRole('link', { name: 'All claims' }).click();
  await page.getByRole('link', { name: 'Missing money' }).click();
  const row = page.locator('tbody tr', { has: page.locator(`a[href="#/claims/${id}"]`) });
  await expect(row).toContainText('Paid short');
  await expect(row).toContainText('₹10,000 disputed');

  // 3. The insurer pays the rest: settled
  await row.getByRole('link').click();
  await page.getByLabel('Amount received (₹)').fill('10000');
  await page.getByLabel('Bank reference (UTR)').fill(`${utr}-2`);
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('Settled');
  await expect(page.getByText('Every rupee claimed is paid or explained.')).toBeVisible();
  await api.dispose();
});
