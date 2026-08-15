/**
 * Dogfooding: drive the dashboard so it records itself.
 *
 * The recorder is loaded by the dashboard's own index.html, so a real browser
 * clicking through real screens produces real sessions through the real ingest
 * path. Nothing here fabricates a recording — that is the point. If the
 * recorder is broken, this produces nothing, which is exactly the signal you
 * want.
 *
 *   npm run dogfood
 *
 * Afterwards the sessions appear under the "Total Retest (itself)" website,
 * ready to promote — or already promoted, if an AI endpoint is configured.
 */
import { chromium, type Page } from 'playwright';

const WEB_URL = process.env.PUBLIC_WEB_URL ?? 'http://localhost:4040';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'change-me-before-first-boot';

/**
 * The journeys worth having as a regression suite for this tool.
 *
 * Chosen to cover the screens whose breakage would matter most: signing in,
 * setting a website up, and reviewing a failure — the three things a user has
 * to be able to do for Total Retest to be any use at all.
 */
const JOURNEYS: { name: string; run: (page: Page) => Promise<void> }[] = [
  {
    name: 'Sign in',
    run: async (page) => {
      await page.getByLabel('Email').fill(ADMIN_EMAIL);
      await page.getByLabel('Password').fill(ADMIN_PASSWORD);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.getByRole('heading', { name: 'Websites' }).waitFor({ timeout: 15_000 });
    },
  },
  {
    name: 'Create a website',
    run: async (page) => {
      await signIn(page);
      await page.getByRole('button', { name: 'Add website' }).click();
      await page.getByLabel('Name').fill(`Dogfood target ${Date.now()}`);
      await page.getByLabel(/Base URL/).fill('https://example.com');
      await page.getByRole('button', { name: 'Create website' }).click();
      await page.waitForTimeout(1200);
    },
  },
  {
    name: 'Whitelist an origin',
    run: async (page) => {
      await signIn(page);
      await page.locator('a', { hasText: 'Total Retest (itself)' }).first().click();
      await page.getByRole('button', { name: 'Whitelist' }).click();
      await page.getByLabel('Add an origin').fill('https://staging.example.com');
      await page.getByRole('button', { name: 'Test', exact: true }).click();
      await page.waitForTimeout(1200);
    },
  },
  {
    name: 'Review a run',
    run: async (page) => {
      await signIn(page);
      await page.locator('a', { hasText: 'Total Retest (itself)' }).first().click();
      await page.getByRole('button', { name: 'Runs' }).click();
      await page.waitForTimeout(800);
      const openButton = page.getByRole('link', { name: 'Open' }).first();
      if (await openButton.count()) {
        await openButton.click();
        await page.waitForTimeout(1500);
      }
    },
  },
];

async function signIn(page: Page): Promise<void> {
  await page.getByLabel('Email').fill(ADMIN_EMAIL);
  await page.getByLabel('Password').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Websites' }).waitFor({ timeout: 15_000 });
}

async function main(): Promise<void> {
  const browser = await chromium.launch();
  let recorded = 0;

  for (const journey of JOURNEYS) {
    // A fresh context per journey, so each produces one self-contained session
    // starting from a logged-out page — which is what a flow needs in order to
    // replay from scratch.
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    try {
      await page.goto(WEB_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 });

      // Wait for the handshake, not just for the script to exist. The recorder
      // only starts listening once the server confirms this origin is
      // whitelisted, and Playwright types fast enough to beat that — which
      // silently loses the first few interactions of every journey.
      const recorderPresent = await page
        .waitForFunction(
          () => (window as { TotalRetest?: { isRecording?: boolean } }).TotalRetest?.isRecording === true,
          undefined,
          { timeout: 10_000 },
        )
        .then(() => true)
        .catch(() => false);

      if (!recorderPresent) {
        console.error(
          '[dogfood] the recorder is not loaded on the dashboard.\n' +
            '          Rebuild the web image with VITE_TR_RECORDER_URL and VITE_TR_PROJECT_KEY set,\n' +
            '          and make sure `npm run seed` has whitelisted this origin.',
        );
        await context.close();
        break;
      }

      console.log(`[dogfood] ${journey.name}…`);
      await journey.run(page);

      // Let the batching interval fire, then stop the recorder explicitly.
      //
      // A real user's tab fires `pagehide` and the recorder flushes with
      // `sendBeacon`; Playwright's context.close() is more abrupt than that and
      // the beacon does not reliably make it out, leaving the session stuck in
      // `recording`. Calling stop() awaits the final flush, which is both
      // deterministic here and exercises the explicit-stop path.
      await page.waitForTimeout(6000);
      await page.evaluate(async () => {
        await (window as { TotalRetest?: { stop(reason?: string): Promise<void> } }).TotalRetest?.stop(
          'explicit',
        );
      });
      await page.waitForTimeout(500);
      await context.close();
      recorded += 1;
    } catch (error) {
      console.warn(`[dogfood] ${journey.name} failed: ${String(error)}`);
      await context.close().catch(() => undefined);
    }
  }

  await browser.close();
  console.log(`[dogfood] recorded ${recorded} of ${JOURNEYS.length} journeys`);
  console.log('[dogfood] open the dashboard → Total Retest (itself) → Sessions');
}

main().catch((error: unknown) => {
  console.error('[dogfood] failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
