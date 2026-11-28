import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CUSTOM_ART_PREFIX, CustomArtFiles, customArtFileName, decodeImageDataUrl, isValidCustomArtUrl } from '../../src/main/custom-art';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16, 1)]);
const pngUrl = `data:image/png;base64,${PNG.toString('base64')}`;

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-art-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe('decodeImageDataUrl', () => {
  it('accepts a real png and rejects other content or types', () => {
    expect(decodeImageDataUrl(pngUrl)?.ext).toBe('png');
    expect(decodeImageDataUrl(`data:image/png;base64,${Buffer.from('<svg/>').toString('base64')}`)).toBeNull();
    expect(decodeImageDataUrl(`data:image/svg+xml;base64,${PNG.toString('base64')}`)).toBeNull();
    expect(decodeImageDataUrl('https://example.com/a.png')).toBeNull();
    expect(decodeImageDataUrl('data:image/png;base64,')).toBeNull();
  });
});

describe('isValidCustomArtUrl', () => {
  it('allows SteamGridDB and Steam images, local copies, nothing else', () => {
    expect(isValidCustomArtUrl('https://cdn2.steamgriddb.com/grid/abc.png')).toBe(true);
    expect(isValidCustomArtUrl('https://cdn.cloudflare.steamstatic.com/steam/apps/1/header.jpg')).toBe(true);
    expect(isValidCustomArtUrl(`${CUSTOM_ART_PREFIX}0123456789abcdef.png`)).toBe(true);
    expect(isValidCustomArtUrl(`${CUSTOM_ART_PREFIX}../secrets.bin`)).toBe(false);
    expect(isValidCustomArtUrl('http://cdn2.steamgriddb.com/a.png')).toBe(false);
    expect(isValidCustomArtUrl('https://evil.example.com/a.png')).toBe(false);
    expect(isValidCustomArtUrl('file:///C:/a.png')).toBe(false);
  });
});

describe('CustomArtFiles', () => {
  it('saves, reads and removes a local image', async () => {
    const files = new CustomArtFiles(dir, () => '0123456789abcdef');
    const url = await files.save(pngUrl);
    expect(url).toBe(`${CUSTOM_ART_PREFIX}0123456789abcdef.png`);
    const name = customArtFileName(url)!;
    const read = await files.read(name);
    expect(read?.contentType).toBe('image/png');
    expect(Buffer.compare(read!.body, PNG)).toBe(0);
    await files.remove(url);
    expect(await readdir(dir)).toEqual([]);
  });

  it('rejects a non-image and never reads outside its folder', async () => {
    const files = new CustomArtFiles(dir);
    await expect(files.save('data:text/plain;base64,aGVsbG8=')).rejects.toThrow('bad-image');
    expect(await files.read('../x.png')).toBeNull();
    expect(await files.read('0123456789abcdef.png')).toBeNull();
  });
});
