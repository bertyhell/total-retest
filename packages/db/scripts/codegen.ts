/**
 * Regenerate the typed query functions from src/queries/*.sql.
 *
 * TypeSQL infers types by asking a live Postgres to describe each statement,
 * so this needs a database with the migrations already applied. That is a
 * development-time step only: the generated .ts files are committed, so Docker
 * builds and CI never need a database.
 *
 *   docker compose up -d postgres
 *   npm run db:migrate
 *   npm run db:codegen
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { loadDbConfig } from '../src/config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(here, '..');

function main(): void {
  const config = loadDbConfig({
    ...process.env,
    // Codegen normally runs from the host against the mapped dev port, while
    // DATABASE_URL in .env points at the container hostname. Prefer an explicit
    // override so both can coexist.
    DATABASE_URL:
      process.env.CODEGEN_DATABASE_URL ??
      process.env.DATABASE_URL ??
      'postgres://totalretest:totalretest@localhost:5433/totalretest',
  });

  // TypeSQL introspects whatever schema the connection resolves to, so the
  // search_path has to travel with the URL exactly as it does for the pool.
  const searchPath = encodeURIComponent(`-c search_path="${config.schema}"`);
  const separator = config.connectionString.includes('?') ? '&' : '?';
  const databaseUri = `${config.connectionString}${separator}options=${searchPath}`;

  fs.writeFileSync(
    path.join(packageRoot, 'typesql.json'),
    `${JSON.stringify({ databaseUri, sqlDir: './src/queries', client: 'pg' }, null, 2)}\n`,
  );

  console.log(`[codegen] compiling src/queries against schema "${config.schema}"`);
  execFileSync('npx', ['typesql', 'compile'], { cwd: packageRoot, stdio: 'inherit' });

  const generated = fs
    .readdirSync(path.join(packageRoot, 'src/queries'))
    .filter((file) => file.endsWith('.ts') && file !== 'index.ts');
  console.log(`[codegen] ${generated.length} query modules generated`);
}

main();
