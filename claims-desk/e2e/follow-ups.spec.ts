import { test, expect, request as apiRequest } from '@playwright/test';
import { claimWithReply } from './api';

// B2 on the real screens. The claim is set up through the API (port 4010, test database) up to the insurer's question,
// so this test only clicks through the new part.
test('staff answer the insurer’s question, then ask for a higher amount after approval', async ({ page }) => {
  const api = await apiRequest.newContext({ baseURL: 'http://127.0.0.1:4010' });
  const id = await claimWithReply(api, 'QUERY');
  await page.goto(`/#/claims/${id}`);
  await expect(page.locator('.patient-meta .badge')).toHaveText('Insurer query');

  // 1. Answer both questions; the AI writes the email; staff send it
  await expect(page.getByRole('heading', { name: "Answer the insurer's question" })).toBeVisible();
  const answers = page.locator('.follow-up textarea');
  await expect(answers).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Write the answer email' })).toBeDisabled();
  await answers.nth(0).fill('There were no earlier consultations for this illness.');
  await answers.nth(1).fill('The pain started on 26 December 2026.');
  await page.getByRole('button', { name: 'Write the answer email' }).click();
  await expect(page.getByLabel('Subject')).toHaveValue('Reply to query (ref PA-SAMPLE-1001): Neha Kapoor, B-77302');
  await expect(page.getByLabel('Email')).toHaveValue(/The pain started on 26 December 2026\./);
  await page.getByRole('button', { name: 'Approve and send' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('PA sent');
  await expect(page.getByText('Emails sent after the PA request')).toBeVisible();

  // 2. The insurer approves ₹80,000
  await page.getByRole('radio', { name: 'Paste email' }).click();
  await page.getByLabel("The insurer's email").fill('Cashless approved for Rs 80,000. Ref PA-SAMPLE-1001.');
  await page.getByRole('button', { name: 'Read the reply' }).click();
  await page.getByRole('button', { name: 'Confirm reply' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('Approved');

  // 3. A complication: ask for ₹1,20,000
  await page.getByRole('button', { name: 'Ask for more' }).click();
  await page.getByLabel('New total expected cost (₹)').fill('80000');
  await expect(page.getByText('The new total must be more than the approved ₹80,000.')).toBeVisible();
  await page.getByLabel('New total expected cost (₹)').fill('120000');
  await expect(page.getByText('asking for ₹40,000 more')).toBeVisible();
  await page.getByLabel('Extra days in hospital').fill('2');
  await page.getByLabel('Why is more needed?').fill('Complication after surgery: 2 more days in hospital.');
  await page.getByRole('button', { name: 'Write the request email' }).click();
  await expect(page.getByLabel('Email')).toHaveValue(/raised to Rs 1,20,000/);
  await page.getByRole('button', { name: 'Approve and send' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('PA sent');
  await expect(page.locator('.facts')).toContainText('₹1,20,000'); // the new expected cost
  await expect(page.locator('.sent-list details')).toHaveCount(2);

  await page.getByRole('button', { name: /History/ }).click();
  await expect(page.getByText('AI wrote the request for a higher amount (₹1,20,000)')).toBeVisible();
  await api.dispose();
});
