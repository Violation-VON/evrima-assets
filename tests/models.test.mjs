import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

test('packed models package downloads and exports binary files', () => {
    const work = mkdtempSync(join(tmpdir(), 'evrima-models-test-'));
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const invoke = (exe, args, options = {}) => execFileSync(exe, args, {
        encoding: 'utf8', ...options, shell: process.platform === 'win32' && exe === npm,
    });
    try {
        const packageDir = join(work, 'package');
        const project = join(work, 'project');
        const source = join(work, 'source');
        mkdirSync(join(packageDir, 'dist'), { recursive: true });
        mkdirSync(project);
        mkdirSync(join(source, 'characters', 'fixture'), { recursive: true });
        writeFileSync(join(source, 'characters', 'fixture', 'model.glb'), 'fixture');
        const archive = join(work, 'characters.tar.gz');
        invoke('tar', ['-czf', archive, '-C', source, 'characters']);
        const bytes = readFileSync(archive);
        copyFileSync(resolve('packages/models/package.json'), join(packageDir, 'package.json'));
        copyFileSync(resolve('packages/models/dist/download.js'), join(packageDir, 'dist', 'download.js'));
        writeFileSync(join(packageDir, 'archive.json'), JSON.stringify({
            version: '0.1.0', url: 'https://example.invalid/characters.tar.gz',
            bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
        }));
        const mock = join(work, 'mock.mjs');
        writeFileSync(mock, `import { readFile } from 'node:fs/promises';
const real = globalThis.fetch;
globalThis.fetch = async (url, opts) => String(url) === 'https://example.invalid/characters.tar.gz'
    ? new Response(await readFile(${JSON.stringify(archive)})) : real(url, opts);`);
        const packInfo = JSON.parse(invoke(npm, ['pack', '--json', '--ignore-scripts', '--pack-destination', work], { cwd: packageDir }));
        assert(!packInfo[0].files.some(file => file.path.startsWith('characters/')));
        writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'fixture', private: true, type: 'module' }));
        const env = { ...process.env, NODE_OPTIONS: '--import=' + pathToFileURL(mock).href, XDG_CACHE_HOME: join(work, 'cache') };
        invoke(npm, ['install', join(work, packInfo[0].filename), '--no-audit', '--no-fund', '--ignore-scripts'], { cwd: project, env });
        invoke(npm, ['install-scripts', 'approve', '@evrima-assets/models'], { cwd: project, env });
        invoke(npm, ['rebuild', '@evrima-assets/models', '--foreground-scripts', '--ignore-scripts=false'], { cwd: project, env });
        const installed = join(project, 'node_modules', '@evrima-assets', 'models', 'characters', 'fixture', 'model.glb');
        assert.equal(readFileSync(installed, 'utf8'), 'fixture');
        writeFileSync(join(project, 'resolve.mjs'), `import {readFileSync} from "node:fs";
console.log(readFileSync(new URL(import.meta.resolve("@evrima-assets/models/characters/fixture/model.glb")), "utf8"));`);
        assert.equal(invoke('node', ['resolve.mjs'], { cwd: project }).trim(), 'fixture');
        const dest = join(work, 'manual');
        invoke('node', [join(packageDir, 'dist', 'download.js'), '--output', dest], { cwd: project, env });
        assert(existsSync(join(dest, 'characters', 'fixture', 'model.glb')));
        // A second manual invocation must work without touching the network.
        invoke('node', [join(packageDir, 'dist', 'download.js'), '--output', dest], { cwd: project });
    } finally { rmSync(work, { recursive: true, force: true }); }
});
