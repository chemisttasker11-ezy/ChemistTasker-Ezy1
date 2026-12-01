// Supplemental capture only. Never changes the acceptance spec or approved PNGs.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const [rootArg, outputArg, expectedSource] = process.argv.slice(2);
if (!rootArg || !outputArg || !/^[a-f0-9]{40}$/.test(expectedSource || '')) throw new Error('Expected source root, output directory and immutable commit.');
const root = path.resolve(rootArg), output = path.resolve(outputArg);
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
if (git('rev-parse', 'HEAD') !== expectedSource) throw new Error('Capture source mismatch.');
const boundPaths = [
  'frontend_web/src/layouts/DashboardTopShell.tsx', 'frontend_web/src/layouts/DashboardSideNav.tsx',
  'frontend_web/src/theme/sleekTheme.tsx', 'frontend_web/e2e/frontend-appearance.spec.mjs',
  'frontend_web/e2e/support/apiFixture.mjs', 'frontend_web/e2e/support/reviewFixture.mjs',
  'frontend_web/e2e/run-tests.mjs', 'frontend_web/e2e/playwright.config.mjs',
  'frontend_web/package-lock.json', 'frontend_web/e2e/package-lock.json',
];
if (git('diff', '--name-only', 'HEAD', '--', 'frontend_web/src', 'shared-core/src', ...boundPaths)) throw new Error('Tracked capture source is dirty.');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const original = readFileSync(path.join(root, 'frontend_web/e2e/frontend-appearance.spec.mjs'), 'utf8');
if (digest(original) !== 'aeadc4fd9afcab0169282e40b74f4d5831479f1bd94e28d5b0b7a900121716a5') throw new Error(`Appearance fixture changed (${digest(original)}); review the capture harness again.`);
const start = original.indexOf('    const snapshotName = ');
if (start < 0 || start !== original.lastIndexOf('    const snapshotName = ')) throw new Error('Expected one screenshot boundary.');
const capture = `    const snapshotName = \`\${name}-\${mode}-\${width}.png\`;
    await expect(page.locator('html')).toHaveAttribute('data-ct-theme', mode);
    const state = await page.evaluate(() => {
      const header = document.querySelector('header');
      const title = header && [...header.querySelectorAll('div')].find(node => getComputedStyle(node).gridArea === 'title');
      const logo = document.querySelector('aside[aria-label="Dashboard navigation"] img[alt="ChemistTasker"]');
      const describe = node => node ? { box: node.getBoundingClientRect().toJSON(), color: getComputedStyle(node).color,
        background: getComputedStyle(node).backgroundColor, display: getComputedStyle(node).display } : null;
      return { theme: document.documentElement.getAttribute('data-ct-theme'), header: describe(header), titleBlock: describe(title),
        titles: title ? [...title.querySelectorAll('.MuiTypography-root')].map(describe) : [],
        logo: describe(logo), logoLink: describe(logo?.closest('a')) };
    });
    const bytes = await page.screenshot({ path: path.join(proposalOutput, snapshotName), animations: 'disabled', caret: 'hide' });
    await writeFile(path.join(proposalOutput, snapshotName + '.json'), JSON.stringify({ source: proposalSource, name, mode, width,
      png_sha256: createHash('sha256').update(bytes).digest('hex'), state }, null, 2) + '\\n');
  });
}
`;
mkdirSync(output, { recursive: true });
const temporarySpec = 'frontend-dark-shell-proposal.capture.spec.mjs';
writeFileSync(path.join(root, 'frontend_web/e2e', temporarySpec),
  `import { writeFile } from 'node:fs/promises';\nimport path from 'node:path';\nimport { createHash } from 'node:crypto';\nconst proposalOutput = ${JSON.stringify(output)};\nconst proposalSource = ${JSON.stringify(expectedSource)};\n`
  + original.slice(0, start) + capture);
writeFileSync(path.join(output, 'source.json'), JSON.stringify({ source: expectedSource, tree: git('rev-parse', 'HEAD^{tree}'),
  purpose: 'Unapproved Windows proposals; no acceptance baseline is rewritten.',
  original_appearance_spec_sha256: digest(original),
  source_files: Object.fromEntries(boundPaths.map(file => [file, digest(readFileSync(path.join(root, file)))])),
  temporary_capture_spec_sha256: digest(readFileSync(path.join(root, 'frontend_web/e2e', temporarySpec))),
}, null, 2) + '\n');
console.log(`Prepared 24-view Windows proposal capture for ${expectedSource}; original appearance assertions and approved images remain unchanged.`);
