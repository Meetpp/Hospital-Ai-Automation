import { test, expect, request as apiRequest } from '@playwright/test';
import path from 'node:path';
import { claimWithReply, PAPERS } from './api';

// B3 on the real screens: from approval to a sent final claim. The fake AI reads the papers by the type staff choose.
test('staff start the final claim, check the final bill and discharge summary, and send it', async ({ page }) => {
  const api = await apiRequest.newContext({ baseURL: 'http://127.0.0.1:4010' });
  const id = await claimWithReply(api, 'APPROVED');
  await page.goto(`/#/claims/${id}`);
  await expect(page.locator('.patient-meta .badge')).toHaveText('Approved');

  // 1. The patient is going home
  await page.getByRole('button', { name: /Final claim/ }).click();
  await page.getByRole('button', { name: 'Start the final claim' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('Final claim');
  await expect(page.getByText('Still to upload and confirm: final bill, discharge summary.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Write the final claim email' })).toBeDisabled();

  // 2. Upload both papers and confirm what the AI read
  for (const type of ['Final bill', 'Discharge summary']) {
    await page.getByLabel('This paper is a').selectOption({ label: type });
    await page.locator('input[type=file]').setInputFiles(path.join(PAPERS, '03-doctor-note/paper.png'));
    await expect(page.getByRole('button', { name: 'Confirm details' })).toBeVisible();
    if (type === 'Final bill') await expect(page.getByLabel('Bill total (₹)')).toHaveValue('92500');
    await page.getByRole('button', { name: 'Confirm details' }).click();
    await expect(page.getByRole('button', { name: 'Confirm details' })).toHaveCount(0);
  }
  await expect(page.getByText('2 of 2 needed papers confirmed')).toBeVisible();
  await expect(page.locator('.check-block')).toHaveCount(0);
  await expect(page.getByText(/₹12,500 more than the approved ₹80,000/)).toBeVisible();
  await expect(page.locator('.policy-grid')).toContainText('Acute appendicitis');

  // 3. AI writes the final claim; staff check and send it
  await page.getByRole('button', { name: 'Write the final claim email' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('Final ready');
  await expect(page.getByLabel('Subject')).toHaveValue('Final claim (PA ref PA-SAMPLE-1001): Neha Kapoor, B-77302');
  await expect(page.getByLabel('Email')).toHaveValue(/Final bill total: Rs 92,500/);
  await page.getByRole('button', { name: 'Approve and send' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('Final sent');
  // The page moves on to the payment; the sent final claim stays on its step.
  await expect(page.getByRole('heading', { name: 'Payment', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Final claim/ }).click();
  await expect(page.getByText('Claimed ₹92,500. Next: wait for the insurer to pay.')).toBeVisible();
  await api.dispose();
});
