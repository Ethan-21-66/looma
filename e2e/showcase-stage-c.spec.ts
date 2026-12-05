import { expect, test } from '@playwright/test';

test.describe('Stage C Showcase Interactive Stage & Launch-Intent Contract', () => {
  test('supports interactive takeover inside Live Console Preview and preserves prefill-only intent on signed-out launch to /workspace', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Click Hero "Preview Console" anchor to scroll into Stage C section
    await page.getByTestId('hero-jump-to-console').click();

    const stage = page.getByTestId('live-console-stage');
    await expect(stage).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('stage-c-simulated-badge')).toHaveText(
      'SIMULATED DEMO'
    );

    // Switch to Parallel Model Compare scene tab
    await page.getByTestId('demo-scene-tab-compare').click();

    // Trigger takeover by clicking/typing in the composer input inside the stage
    const stageInput = page.getByTestId('stage-c-composer-input');
    const customPrompt =
      'Compare Gemini 4 Hydrogen vs GPT-OSS 120B on zero-downtime Postgres migrations';
    await stageInput.click();
    await expect(page.getByTestId('takeover-active-pill')).toBeVisible();
    await expect(page.getByTestId('resume-auto-tour')).toBeVisible();
    await expect(stage).toHaveAttribute('data-takeover', 'true');

    await stageInput.fill(customPrompt);
    await page.getByTestId('stage-c-run-demo').click();

    // Takeover preserves real Compare layout (user bubble + Vote A/B + Reveal Models, zero debug text)
    await expect(page.getByTestId('stage-c-user-bubble')).toContainText(
      customPrompt
    );
    await expect(page.getByTestId('compare-vote-a')).toBeVisible();
    await expect(page.getByTestId('compare-reveal-models')).toBeVisible();
    await expect(page.getByText(/SIMULATED DEMO TAKEOVER/i)).toHaveCount(0);

    // Test Blind Vote and Reveal Models interactively
    await page.getByTestId('compare-vote-a').click();
    await expect(page.getByTestId('compare-vote-a')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.getByTestId('compare-reveal-models').click();
    await expect(stage).toContainText('gemini-4-hydrogen');
    await expect(stage).toContainText('openai/gpt-oss-120b');

    // Verify "Open in Live Console" encodes validated launch contract
    const launchLink = page.getByTestId('open-in-live-console-link');
    const href = await launchLink.getAttribute('href');
    expect(href).toContain('/workspace?');
    expect(href).toContain('mode=compare');
    expect(href).toContain('from=showcase');

    // Signed-out launch -> /workspace with prompt PREFILLED (never auto-sent)
    await launchLink.click();
    await page.waitForURL((url) => url.pathname === '/workspace', {
      timeout: 15_000,
    });

    // Dismiss onboarding tour if it pops up on first visit
    const tourDialog = page.locator('[aria-labelledby="feature-tour-title"]');
    await tourDialog
      .waitFor({ state: 'visible', timeout: 2500 })
      .then(async () => {
        await page.getByRole('button', { name: 'Skip Tour' }).first().click();
        await expect(tourDialog).toBeHidden();
      })
      .catch(() => {});

    const composer = page.getByRole('textbox', { name: 'Prompt composer' });
    await expect(composer).toHaveValue(customPrompt);
    // Confirm prefill-only (no auto-send error banner appeared)
    await expect(page.getByText(/Sign in required/i)).toHaveCount(0);

    // Simulate navigating away to /sign-in and returning to /workspace -> intent persists via sessionStorage
    await page.goto('/sign-in');
    await page.goto('/workspace');
    await expect(
      page.getByRole('textbox', { name: 'Prompt composer' })
    ).toHaveValue(customPrompt);

    expect(pageErrors).toEqual([]);
  });
});
