// Builds the package into dist/.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
const tsc = (...options: string[]) => {
  const all = ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.build.json', ...options];
  execFileSync(process.execPath, all, { stdio: 'inherit' });
};
// The code without comments, to keep the package small; then the types again, with them.
tsc('--removeComments');
tsc('--emitDeclarationOnly');
