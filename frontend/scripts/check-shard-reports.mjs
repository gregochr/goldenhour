// Fails unless every Vitest shard left its blob report and ran at least one test, so a merge of
// part of the suite can never pass. Usage: node scripts/check-shard-reports.mjs <reportsDir> <shardCount>
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const [dir, countArg] = process.argv.slice(2);
const count = Number(countArg);
const problems = [];

if (!dir || !Number.isInteger(count) || count < 1) {
  console.error('usage: node scripts/check-shard-reports.mjs <reportsDir> <shardCount>');
  process.exit(2);
}

const blobDir = join(dir, 'blob');
const expected = Array.from({ length: count }, (_, i) => `blob-${i + 1}.json`);
const found = existsSync(blobDir) ? readdirSync(blobDir).sort() : [];
if (found.join(',') !== expected.join(',')) {
  problems.push(`blob reports: expected [${expected.join(', ')}], found [${found.join(', ')}]`);
}

for (let i = 1; i <= count; i += 1) {
  const file = join(dir, 'summary', `summary-${i}.json`);
  if (!existsSync(file)) {
    problems.push(`shard ${i}: ${file} is missing`);
    continue;
  }
  const { numPassedTests = 0, numFailedTests = 0 } = JSON.parse(readFileSync(file, 'utf8'));
  const ran = numPassedTests + numFailedTests;
  console.log(`shard ${i}: ${ran} tests ran`);
  if (!(ran > 0)) problems.push(`shard ${i} ran no tests`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
