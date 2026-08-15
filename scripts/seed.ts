/**
 * First-run seed.
 *
 * Registers Total Retest as its own first website, so the tool has something
 * to test the moment it boots — and that something is itself.
 *
 * The project key is taken from the environment rather than generated,
 * because of an ordering problem: the dashboard's recorder snippet needs the
 * key baked in at *build* time, but a generated key would not exist until
 * after seeding. Fixing it in configuration lets both sides agree.
 *
 *   npm run seed
 */
import { createPool, loadDbConfig, maybeOne, originInsert, websiteInsert, websiteFindByProjectKey } from '@total-retest/db';
import { DEFAULT_WEBSITE_SETTINGS, normalizeOrigin } from '@total-retest/shared';

const DOGFOOD_KEY = process.env.VITE_TR_PROJECT_KEY ?? 'dogfood-project-key';

async function main(): Promise<void> {
  const config = loadDbConfig();
  const pool = createPool(config);

  try {
    // Two different URLs, deliberately.
    //
    // `webUrl` is where a *browser* loads the dashboard, and therefore what has
    // to be whitelisted for recording. `targetUrl` is where the *runner*
    // reaches it, which inside a container network is the compose service name
    // — `localhost` there is the runner's own container. Conflating them is
    // the first thing that breaks when this moves into Docker.
    const webUrl = process.env.PUBLIC_WEB_URL ?? 'http://localhost:4040';
    const targetUrl = process.env.DOGFOOD_TARGET_URL ?? webUrl;

    const [existing] = await websiteFindByProjectKey(pool, { projectKey: DOGFOOD_KEY });
    if (existing) {
      console.log(`[seed] dogfood website already registered (${existing.id})`);
      await ensureOrigins(pool, existing.id, webUrl);
      return;
    }

    const website = await maybeOne(pool, (client) =>
      websiteInsert(client, {
        name: 'Total Retest (itself)',
        baseUrl: targetUrl,
        projectKey: DOGFOOD_KEY,
        settings: {
          ...DEFAULT_WEBSITE_SETTINGS,
          // The dashboard renders relative timestamps ("3m ago") that change
          // between runs by design. Masking them at capture time is what keeps
          // dogfood runs from failing on the clock rather than on a regression.
          maskSelectors: ['[data-tr-volatile]'],
        },
      }),
    );
    if (!website) throw new Error('Could not create the dogfood website');

    console.log(`[seed] registered "${website.name}" (${website.id})`);
    await ensureOrigins(pool, website.id, webUrl);
    console.log(`[seed] project key: ${DOGFOOD_KEY}`);
  } finally {
    await pool.end();
  }
}

/**
 * Whitelist the places the dashboard is served from.
 *
 * Both the docker port and the Vite dev port, so dogfooding works whether the
 * stack is running from compose or from `npm run dev`.
 */
async function ensureOrigins(
  pool: ReturnType<typeof createPool>,
  websiteId: string,
  webUrl: string,
): Promise<void> {
  const origins = new Set(
    [webUrl, 'http://localhost:4040']
      .map((value) => normalizeOrigin(value))
      .filter((value): value is string => value !== null),
  );

  for (const origin of origins) {
    try {
      await maybeOne(pool, (client) =>
        originInsert(client, { websiteId, origin, wildcard: false, enabled: true }),
      );
      console.log(`[seed] whitelisted ${origin}`);
    } catch (error) {
      // Already present. Seeding must be safe to re-run.
      if ((error as { code?: string }).code !== '23505') throw error;
    }
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error('[seed] failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
