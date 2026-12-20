#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';

interface Archive {
    version: string;
    url: string;
    sha256: string;
}

const markerName = '.evrima-assets.sha256';

async function sha256(path: string): Promise<string> {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest('hex');
}

async function validArchive(path: string, archive: Archive): Promise<boolean> {
    try {
        return await sha256(path) === archive.sha256;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw error;
    }
}

async function exists(path: string): Promise<boolean> {
    try { await stat(path); return true; }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw error;
    }
}

async function readMarker(path: string): Promise<string | undefined> {
    try { return (await readFile(join(path, markerName), 'utf8')).trim(); }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
    }
}

async function getArchive(archive: Archive): Promise<string> {
    const cache = join(process.env.XDG_CACHE_HOME ?? (process.platform === 'win32'
        ? process.env.LOCALAPPDATA ?? tmpdir()
        : join(homedir(), '.cache')), 'evrima-assets');
    await mkdir(cache, { recursive: true });
    const target = join(cache, archive.sha256 + '.tar.gz');
    if (await validArchive(target, archive)) return target;
    const temp = target + '.' + randomUUID() + '.tmp';
    try {
        console.log('Downloading Evrima assets ' + archive.version);
        const response = await fetch(archive.url, { redirect: 'follow' });
        if (!response.ok || !response.body) throw new Error('Download failed: HTTP ' + response.status);
        await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), createWriteStream(temp, { flags: 'wx' }));
        if (!await validArchive(temp, archive)) throw new Error('Downloaded archive failed SHA-256 verification');
        try { await rename(temp, target); }
        catch (error) {
            // Another installation may have filled the same cache entry.
            if (!await validArchive(target, archive)) throw error;
        }
        return target;
    } finally { await rm(temp, { force: true }); }
}

async function extractArchive(path: string, directory: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
        const child = spawn('tar', ['-xzf', path, '-C', directory], { stdio: 'inherit' });
        child.once('error', error => reject(new Error('Cannot run tar; install a compatible tar executable: ' + error.message)));
        child.once('close', code => code === 0 ? resolve() : reject(new Error('tar exited with code ' + code)));
    });
}

async function install(archive: Archive, output: string): Promise<void> {
    if (!/^[a-f0-9]{64}$/.test(archive.sha256)) throw new Error('Invalid archive SHA-256');
    await mkdir(output, { recursive: true });
    const destination = join(output, 'characters');
    const current = await readMarker(destination);
    if (current === archive.sha256) {
        console.log('Evrima assets already installed: ' + archive.version);
        return;
    }
    if (!current && await exists(destination)) {
        throw new Error('Refusing to overwrite an unmanaged characters directory: ' + destination);
    }
    const path = await getArchive(archive);
    const temporary = await mkdtemp(join(output, '.evrima-assets-'));
    const extracted = join(temporary, 'characters');
    const backup = join(temporary, 'previous');
    try {
        // Only a release archive whose exact hash is pinned by this package reaches tar.
        await extractArchive(path, temporary);
        if (!(await stat(extracted)).isDirectory()) throw new Error('Archive does not contain characters/');
        await writeFile(join(extracted, markerName), archive.sha256 + '\n');
        if (current) await rename(destination, backup);
        try { await rename(extracted, destination); }
        catch (error) {
            if (current) await rename(backup, destination);
            throw error;
        }
        console.log('Installed Evrima assets ' + archive.version + ' into ' + destination);
    } finally { await rm(temporary, { recursive: true, force: true }); }
}

async function main(): Promise<void> {
    const { values } = parseArgs({ options: {
        output: { type: 'string', default: '.' },
        help: { type: 'boolean', short: 'h' },
    } });
    if (values.help) {
        console.log('Usage: evrima-assets [--output DIRECTORY]\nDownloads the assets for this exact package version into DIRECTORY/characters.');
        return;
    }
    const { version, repository } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
        version: string;
        repository: { url: string };
    };
    const url = repository.url.replace(/\.git$/, '') + '/releases/download/assets-v' + version + '/characters.tar.gz';
    const sha256 = (await readFile(new URL('../characters.sha256', import.meta.url), 'utf8')).trim();
    await install({ version, url, sha256 }, resolve(values.output!));
}

main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
