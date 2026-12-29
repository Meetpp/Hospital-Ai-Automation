import { test, expect } from '@playwright/test';
import path from 'node:path';

// Build plan Step 8: Neha's claim goes from new to PA_SENT, clicking through the real screens.
const PAPERS = path.join(__dirname, '../server/test/papers');
const papers = [
  { type: 'Policy card', file: '01-policy-card/paper.png' },
  { type: 'Photo ID', file: '02-photo-id/paper.png' },
  { type: "Doctor's note", file: '03-doctor-note/paper.png' },
  { type: 'Test report', file: '04-test-report-photo/paper.png' },
];

test("Neha's claim goes from new claim to PA sent", async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Test version: do not enter real patient details')).toBeVisible();

  // 1. New claim
  await page.getByRole('link', { name: 'New claim' }).click();
  await page.getByLabel('Patient name').fill('Neha Kapoor');
  await page.getByLabel('Age').fill('34');
  await page.getByLabel('Mobile').fill('9000000001');
  await page.getByLabel('Doctor').fill('Dr. Anil Rao');
  await page.getByLabel('Treatment').fill('Appendix surgery');
  await page.getByLabel('Room type').fill('Single room');
  await page.getByLabel('Room rent a day').fill('4000');
  await page.getByLabel('Expected days').fill('3');
  await page.getByLabel('Expected cost').fill('85000');
  await page.getByRole('button', { name: 'Create claim' }).click();
  await expect(page.getByRole('heading', { name: 'Neha Kapoor' })).toBeVisible();
  await expect(page.locator('.patient-meta .badge')).toHaveText('Policy check');

  // 2. Find and confirm the policy (the mobile number is filled in already)
  await expect(page.getByLabel('Mobile number')).toHaveValue('9000000001');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('button', { name: 'Use this' }).click();
  await expect(page.getByText('Nothing stops the claim')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm policy' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('Preparing PA');

  // 3. Upload the four papers; check and confirm what the AI read
  for (const p of papers) {
    await page.getByLabel('This paper is a').selectOption({ label: p.type });
    await page.locator('input[type=file]').setInputFiles(path.join(PAPERS, p.file));
    await expect(page.getByRole('button', { name: 'Confirm details' })).toBeVisible();
    await page.getByRole('button', { name: 'Confirm details' }).click();
    await expect(page.getByRole('button', { name: 'Confirm details' })).toHaveCount(0);
  }
  await expect(page.getByText('4 of 4 needed papers confirmed')).toBeVisible();
  await expect(page.locator('.check-block')).toHaveCount(0);

  // 4. AI writes the PA email; staff approve and send
  await page.getByRole('button', { name: /PA request/ }).click();
  await page.getByRole('button', { name: 'Write the PA email' }).click();
  await expect(page.locator('.patient-meta .badge')).toHaveText('PA ready');
  await expect(page.getByLabel('Subject')).toHaveValue('Cashless PA request: Neha Kapoor, B-77302');
  await expect(page.getByLabel('Email')).toHaveValue(/Insurance Desk/);
  await page.getByRole('button', { name: 'Approve and send' }).click();

  // 5. Sent, in test mode
  await expect(page.locator('.patient-meta .badge')).toHaveText('PA sent');
  await expect(page.getByText('Test only: no email was sent.')).toBeVisible();
  await expect(page.getByText('Sent to preauth@sampletpa.example')).toBeVisible();

  // 6. History shows every step, by Test staff
  await page.getByRole('button', { name: /History/ }).click();
  await expect(page.getByText('Created the claim')).toBeVisible();
  await expect(page.getByText(/Approved and sent the PA email to preauth@sampletpa\.example/)).toBeVisible();

  // 7. The list shows the claim as sent
  await page.getByRole('link', { name: 'All claims' }).click();
  await expect(page.locator('tbody tr').first()).toContainText('PA sent');
});
