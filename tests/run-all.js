import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testFiles = fs
  .readdirSync(__dirname)
  .filter((name) => name.startsWith('test-') && name.endsWith('.js'))
  .sort();

let passed = 0;
let failed = 0;

console.log('=== FileSure Automated Test Suite ===\n');

for (const file of testFiles) {
  const fullPath = path.join(__dirname, file);
  try {
    const output = execFileSync(process.execPath, [fullPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    passed += 1;
    process.stdout.write(output);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${file}`);
    if (error.stdout) process.stdout.write(error.stdout);
    if (error.stderr) process.stderr.write(error.stderr);
  }
}

console.log(`\nSummary: ${passed}/${testFiles.length} suites passed (${failed} failed).`);
process.exit(failed === 0 ? 0 : 1);
