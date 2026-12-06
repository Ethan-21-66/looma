import { expect, test } from '@playwright/test';

test.describe('Stage C Showcase Interactive Stage & Launch-Intent Contract', () => {
  test('supports interactive takeover inside Live Console Preview and preserves prefill-only intent on signed-out launch to /workspace', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Click top-nav "Preview" anchor to scroll into Section 07
    await page.getByRole('link', { name: 'Preview', exact: true }).click();

    const stage = page.getByTestId('live-console-stage');
    await expect(stage).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('stage-c-simulated-badge')).toHaveText(
      'SIMULATED DEMO'
    );

    // Verify ONLY ONE theme toggle exists on the page (top nav only)
    await expect(page.getByTestId('showcase-theme-toggle')).toHaveCount(1);

    // Before takeover, "Open in Live Console" is a crisp secondary bordered action (never competes with final CTA)
    const launchLink = page.getByTestId('open-in-live-console-link');
    await expect(launchLink).toHaveAttribute('data-variant', 'secondary');
    const routeHref = await launchLink.getAttribute('href');
    expect(routeHref).toContain('mode=chat');
    expect(routeHref).toContain('Kyoto');
    expect(routeHref).toContain('from=showcase');

    // Switch to Parallel Model Compare scene tab -> Blind Mode MUST mask subheader model IDs
    await page.getByTestId('demo-scene-tab-compare').click();
    await expect(page.getByTestId('stage-c-subheader-title')).toContainText(
      'Blind Arena · 2 Masked Lanes'
    );
    await expect(page.getByTestId('stage-c-subheader-title')).not.toContainText(
      'gemini-4-hydrogen'
    );

    // Trigger takeover by clicking/typing in the composer input inside the stage
    const stageInput = page.getByTestId('stage-c-composer-input');
    const customPrompt =
      'Compare two concise ways to explain recursion with a visual analogy and code';
    await stageInput.click();
    await expect(page.getByTestId('takeover-active-pill')).toBeVisible();
    await expect(page.getByTestId('resume-auto-tour')).toBeVisible();
    await expect(stage).toHaveAttribute('data-takeover', 'true');
    // After takeover, "Open in Live Console" upgrades to filled vermilion primary
    await expect(launchLink).toHaveAttribute('data-variant', 'primary');

    await stageInput.fill(customPrompt);
    await page.getByTestId('stage-c-run-demo').click();

    // Takeover preserves real Compare layout (user bubble + Vote A/B + Reveal Models, zero debug text)
    await expect(page.getByTestId('stage-c-user-bubble')).toContainText(
      customPrompt
    );
    await expect(page.getByTestId('compare-vote-a')).toBeVisible();
    await expect(page.getByTestId('compare-reveal-models')).toBeVisible();
    await expect(page.getByText(/SIMULATED DEMO TAKEOVER/i)).toHaveCount(0);

    // Test Blind Vote and Reveal Models interactively -> reveals subheader + both lane cards together
    await page.getByTestId('compare-vote-a').click();
    await expect(page.getByTestId('compare-vote-a')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.getByTestId('compare-reveal-models').click();
    await expect(page.getByTestId('stage-c-subheader-title')).toContainText(
      'gemini-4-hydrogen'
    );
    await expect(page.getByTestId('stage-c-subheader-title')).toContainText(
      'openai/gpt-oss-120b'
    );
    await expect(stage).toContainText('gemini-4-hydrogen');
    await expect(stage).toContainText('openai/gpt-oss-120b');

    // Verify "Open in Live Console" encodes validated launch contract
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
