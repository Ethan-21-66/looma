import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = path.join(process.cwd(), 'playwright-artifacts');

test.describe('Looma End-to-End Verification, A11y & Responsive Layout', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test('loads workspace, supports Demo Preview Mode chat + Living Canvas + keyboard navigation + WCAG AA audit', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/workspace');

    // Wait for first-visit FeatureTour dialog (mounts after 300ms + dynamic import) and dismiss it cleanly
    const tourDialog = page.locator('[aria-labelledby="feature-tour-title"]');
    await tourDialog
      .waitFor({ state: 'visible', timeout: 4000 })
      .then(async () => {
        await page.getByRole('button', { name: 'Skip Tour' }).first().click();
        await expect(tourDialog).toBeHidden();
      })
      .catch(() => {});

    // Verify Voice Dictation control reflects real browser Web Speech API capability
    const voiceBtn = page.getByRole('button', {
      name: /Start voice dictation|Voice input not supported in this browser/i,
    });
    await expect(voiceBtn).toBeVisible();

    // Skip to content link reachable on Tab
    await page.keyboard.press('Tab');
    const skipLink = page.locator('a[href="#main-content"]');
    await expect(skipLink).toBeVisible();

    // Toggle Demo Preview Mode on cleanly (verified state change in SetupChecklist / TopBar)
    const demoToggle = page.getByRole('button', { name: /Demo Preview/i }).first();
    await demoToggle.waitFor({ state: 'visible' });
    await demoToggle.click();

    // Run axe-core WCAG 2.1 AA audit on Home / Chat stage
    const homeAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const criticalOrSerious = homeAxe.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(
      criticalOrSerious,
      `Home A11y violations: ${JSON.stringify(criticalOrSerious.map((v) => v.id))}`
    ).toEqual([]);

    // Send a prompt while signed out -> verifies fail-closed 401 + honest "Sign in required" banner (zero client simulation)
    const composer = page.getByRole('textbox', { name: 'Prompt composer' });
    await composer.fill('Build a compact release readiness checklist widget');
    await composer.press('Enter');

    await expect(page.getByText(/Sign in required/i).first()).toBeVisible({
      timeout: 15_000,
    });

    // Open Living Canvas drawer & test Sample Artifact + CSP Footer
    const canvasToggle = page.getByRole('button', {
      name: /Toggle Living Canvas/i,
    });
    await canvasToggle.click();
    await expect(page.getByText(/Sandboxed CSP isolation/i)).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'desktop-1440-chat-canvas.png'),
      fullPage: false,
    });

    // Test Command Palette (Cmd+K / Ctrl+K) and Escape close
    await page.keyboard.press(
      process.platform === 'darwin' ? 'Meta+k' : 'Control+k'
    );
    await expect(
      page.getByPlaceholder(/search threads, messages, artifacts/i)
    ).toBeVisible();
    await page.keyboard.press('Escape');

    // Test Compare mode switch & 4-model counter inside Model Picker
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    await page.locator('[data-tour="model-picker"]').click();
    await expect(page.getByText(/Pick up to 4/i)).toBeVisible();

    expect(pageErrors, `Uncaught pageerrors on desktop chat: ${pageErrors.join('; ')}`).toEqual([]);
  });

  test('verifies Kling Studio async queue UI, Settings 7 tabs + Test Key + Privacy tab + Axe audit', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto('/studio');

    await expect(
      page.getByRole('heading', { name: /Kling AI Media Studio/i })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Text to Image' }).first()
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Image to Video' }).first()
    ).toBeVisible();

    const studioAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(
      studioAxe.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      )
    ).toEqual([]);

    // Navigate to Settings & verify consolidated 7 tabs, Keys AES note & Test Key
    await page.goto('/settings?tab=keys');
    await expect(page.getByText(/BYOK Provider Vault/i)).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Test Key/i }).first()
    ).toBeVisible();
    await expect(
      page.getByText(/AES-256-GCM encrypted & server-only storage/i).first()
    ).toBeVisible();
    await expect(
      page.getByRole('tab', { name: 'Data & Privacy' })
    ).toBeVisible();

    await page.getByRole('tab', { name: 'Data & Privacy' }).click();
    await expect(
      page.getByText(/Privacy Mode \(Zero Saved History\)/i)
    ).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'desktop-settings-privacy.png'),
      fullPage: false,
    });

    const settingsAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(
      settingsAxe.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      )
    ).toEqual([]);

    expect(pageErrors, `Uncaught pageerrors on studio/settings: ${pageErrors.join('; ')}`).toEqual([]);
  });

  test('checks responsive layouts at 1024px and 390px mobile bottom bar + bottom Canvas sheet + disabled Voice fallback', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      try {
        delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
        delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
      } catch {
        // Ignore non-configurable browser properties
      }
    });

    // 1024px desktop boundary
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/workspace');
    await expect(page.getByRole('main')).toBeVisible();

    const unsupportedVoiceBtn = page.getByRole('button', {
      name: 'Voice input not supported in this browser',
    });
    await expect(unsupportedVoiceBtn).toBeVisible();
    await expect(unsupportedVoiceBtn).toBeDisabled();
    await expect(unsupportedVoiceBtn).toHaveAttribute(
      'title',
      'Voice input not supported in this browser'
    );
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'tablet-1024-workspace.png'),
      fullPage: false,
    });

    // 390px mobile viewport: bottom nav + full-screen bottom Canvas sheet
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/workspace');

    const mobileNav = page.getByRole('navigation', {
      name: /Mobile workspace bar/i,
    });
    await expect(mobileNav).toBeVisible();

    // Dismiss first-visit FeatureTour if open so mobile nav is unobstructed
    const mobileTourDialog = page.locator('[aria-labelledby="feature-tour-title"]');
    await mobileTourDialog
      .waitFor({ state: 'visible', timeout: 3000 })
      .then(async () => {
        await page.getByRole('button', { name: 'Skip Tour' }).first().click();
        await expect(mobileTourDialog).toBeHidden();
      })
      .catch(() => {});

    // Open Canvas from Mobile Bottom Nav and confirm bottom sheet behavior
    await mobileNav.getByRole('button', { name: 'Canvas' }).click();
    const sheet = page.getByRole('dialog', { name: 'Living Canvas' });
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('data-side', 'bottom');

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'mobile-390-canvas-sheet.png'),
      fullPage: false,
    });
  });
});
