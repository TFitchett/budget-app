import { expect, test } from '@playwright/test';
import { fullSession } from './session';

test('a whole session breaks no rule of the content security policy and logs no error', async ({ page, browserName }) => {
  const violations: string[] = [];
  const errors: string[] = [];
  await page.exposeFunction('reportViolation', (text: string) => { violations.push(text); });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      void (window as unknown as { reportViolation: (t: string) => Promise<void> })
        .reportViolation(`${e.effectiveDirective} blocked ${e.blockedURI || '(inline)'} at ${e.sourceFile}:${e.lineNumber}`);
    });
  });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await fullSession(page, browserName);
  await page.reload();
  await expect(page.getByTestId('left-figure')).toHaveText('$2,075.00');

  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});

test('the policy is in force: an inline script, a style attribute and a foreign request are refused', async ({ page }) => {
  const violations: string[] = [];
  await page.exposeFunction('reportViolation', (text: string) => { violations.push(text); });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      void (window as unknown as { reportViolation: (t: string) => Promise<void> }).reportViolation(e.effectiveDirective);
    });
  });
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: 'Set up your budget' })).toBeVisible();

  const outcome = await page.evaluate(async () => {
    const script = document.createElement('script');
    script.textContent = 'window.inlineRan = true';
    document.head.append(script);
    const box = document.createElement('div');
    box.setAttribute('style', 'outline-color: rgb(255, 0, 0)');
    document.body.append(box);
    const styled = getComputedStyle(box).outlineColor === 'rgb(255, 0, 0)';
    box.remove();
    const foreign = await fetch('https://example.invalid/').then(() => 'reached', () => 'refused');
    return { inlineRan: (window as unknown as { inlineRan?: boolean }).inlineRan === true, styled, foreign };
  });
  expect(outcome).toEqual({ inlineRan: false, styled: false, foreign: 'refused' });
  await expect.poll(() => [...new Set(violations)].sort()).toEqual(['connect-src', 'script-src-elem', 'style-src-attr']);
});
