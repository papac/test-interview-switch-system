import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');

function depcruise(target: string): {
  violations: { rule: { name: string } }[];
} {
  const out = execFileSync(
    join(root, 'node_modules', '.bin', 'depcruise'),
    [target, '--config', '.dependency-cruiser.cjs', '--output-type', 'json'],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  );
  return JSON.parse(out).summary;
}

describe('architecture boundaries', () => {
  it('src has no boundary violation', () => {
    expect(depcruise('src').violations).toEqual([]);
  });

  it('detects a domain file importing the ORM', () => {
    const names = depcruise('tests/arch/fixtures').violations.map(
      (v) => v.rule.name,
    );
    expect(names).toContain('domain-is-pure');
  });

  it('detects a feature importing another feature internals', () => {
    const names = depcruise('tests/arch/fixtures').violations.map(
      (v) => v.rule.name,
    );
    expect(names).toContain('features-via-index');
  });
});
