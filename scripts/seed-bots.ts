import { execFileSync } from 'node:child_process';
import { buildBotCleanSql, buildBotSeedBatches } from '../worker/seed/botSeedSql.ts';

const DB_IDS = {
  preview: 'a26b9591-98ff-431c-9223-9a1d28492c5b',
  prod: '8edbdf22-c9ef-4b0a-a38f-8448b554c592',
} as const;

type TargetEnv = keyof typeof DB_IDS;

interface ParsedArgs {
  readonly target: TargetEnv;
  readonly confirmProd: boolean;
  readonly isLocal: boolean;
  readonly isClean: boolean;
  readonly isDryRun: boolean;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  let target: TargetEnv = 'preview';
  let confirmProd = false;
  let isLocal = false;
  let isClean = false;
  let isDryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--target') {
      const next = argv[i + 1];
      if (next !== 'preview' && next !== 'prod') {
        throw new Error(`Invalid --target "${String(next)}". Expected "preview" or "prod".`);
      }
      target = next;
      i += 1;
    } else if (arg.startsWith('--target=')) {
      const next = arg.slice('--target='.length);
      if (next !== 'preview' && next !== 'prod') {
        throw new Error(`Invalid --target "${next}". Expected "preview" or "prod".`);
      }
      target = next;
    } else if (arg === '--confirm-prod') {
      confirmProd = true;
    } else if (arg === '--local') {
      isLocal = true;
    } else if (arg === '--clean') {
      isClean = true;
    } else if (arg === '--dry-run') {
      isDryRun = true;
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }

  return { target, confirmProd, isLocal, isClean, isDryRun };
}

function parseCfQueryJson(rawOutput: string): Array<{
  readonly success?: boolean;
  readonly results?: ReadonlyArray<Record<string, unknown>>;
}> {
  const jsonStart = rawOutput.indexOf('[');
  if (jsonStart === -1) {
    throw new Error(`Unexpected cf d1 query output (no JSON array found):\n${rawOutput}`);
  }
  const parsed = JSON.parse(rawOutput.slice(jsonStart)) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error(`Unexpected cf d1 query JSON shape:\n${rawOutput}`);
  }
  return parsed;
}

function executeD1Sql(dbId: string, isLocal: boolean, sql: string): Array<{
  readonly success?: boolean;
  readonly results?: ReadonlyArray<Record<string, unknown>>;
}> {
  const args = [
    'cf',
    'd1',
    'query',
    dbId,
    ...(isLocal ? ['--local'] : []),
    '--sql',
    sql,
  ];

  const stdout = execFileSync('npx', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const responses = parseCfQueryJson(stdout);
  for (const res of responses) {
    if (!res.success) {
      throw new Error(`D1 query returned success=false:\n${stdout}`);
    }
  }
  return responses;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args.target === 'prod' && !args.confirmProd) {
    console.error(
      'Refusing to mutate production D1 without --confirm-prod flag.',
    );
    process.exit(1);
  }

  const dbId = DB_IDS[args.target];
  const mode = args.isClean ? 'clean' : 'seed';
  const scope = args.isLocal ? 'local' : 'remote';

  if (args.isClean) {
    const cleanSql = buildBotCleanSql();
    if (args.isDryRun) {
      console.log(
        `[dry-run] target=${args.target} (${dbId}) scope=${scope} mode=${mode} statements=1`,
      );
      return;
    }
    console.log(`Cleaning bot accounts from ${args.target} (${scope})...`);
    executeD1Sql(dbId, args.isLocal, cleanSql);
  } else {
    const batches = buildBotSeedBatches();
    const totalStatements = batches.reduce((sum, b) => sum + b.statementCount, 0);
    if (args.isDryRun) {
      console.log(
        `[dry-run] target=${args.target} (${dbId}) scope=${scope} mode=${mode} batches=${batches.length} statements=${totalStatements}`,
      );
      return;
    }
    console.log(
      `Seeding ${batches.length} batches (${totalStatements} statements) into ${args.target} (${scope})...`,
    );
    for (const batch of batches) {
      executeD1Sql(dbId, args.isLocal, batch.sql);
      console.log(`  ✓ ${batch.label} (${batch.statementCount} statements)`);
    }
  }

  const summarySql = `
    SELECT
      (SELECT COUNT(*) FROM users WHERE is_bot = 1) AS bot_users,
      (SELECT COUNT(*) FROM libraries l INNER JOIN users u ON u.id = l.owner_id WHERE u.is_bot = 1) AS bot_libraries,
      (SELECT COUNT(*) FROM library_books lb INNER JOIN libraries l ON l.id = lb.library_id INNER JOIN users u ON u.id = l.owner_id WHERE u.is_bot = 1 AND lb.deleted_at IS NULL) AS bot_books,
      (SELECT COUNT(*) FROM posts p INNER JOIN users u ON u.id = p.author_id WHERE u.is_bot = 1 AND p.deleted_at IS NULL) AS bot_posts,
      (SELECT COUNT(*) FROM follows f INNER JOIN users u1 ON u1.id = f.follower_id INNER JOIN users u2 ON u2.id = f.followee_id WHERE u1.is_bot = 1 AND u2.is_bot = 1) AS inter_bot_follows;
  `;
  const summaryResponses = executeD1Sql(dbId, args.isLocal, summarySql);
  const summaryRow = summaryResponses[0]?.results?.[0];
  console.log('Verification summary:', JSON.stringify(summaryRow ?? {}));
}

main();
