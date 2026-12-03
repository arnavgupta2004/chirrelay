import { spawnSync } from 'node:child_process';

const commands = [
  ['npm', ['test']],
  ['npm', ['run', 'test:e2e']],
  ['npm', ['run', 'test:compat']],
  ['npm', ['run', 'build']],
  ['git', ['diff', '--check']],
];
for (const [program, args] of commands) {
  console.log(`\n$ ${program} ${args.join(' ')}`);
  const result = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `${program} ${args.join(' ')}`], { stdio: 'inherit' })
    : spawnSync(program, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log('\nVerification passed.');
