import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  parseAppWorkshopAcf,
  readGameWorkshopMods,
  readInstalledWorkshopCounts,
} from '../../../src/main/steam/workshop';

const SAMPLE_ACF = `"AppWorkshop"
{
  "appid" "367520"
  "WorkshopItemsInstalled"
  {
    "2980142101"
    {
      "size" "48200000"
      "timeupdated" "1760292000"
    }
    "2980142102"
    {
      "size" "3400000"
      "timeupdated" "1758810600"
    }
  }
  "WorkshopItemDetails"
  {
    "2980142101"
    {
      "title" "Custom Knight"
      "timeupdated" "1760292000"
    }
  }
}`;

describe('Steam Workshop local (n° 81)', () => {
  let tmpDir: string | null = null;

  afterEach(async () => {
    if (tmpDir) {
      await rm(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  it('parse appworkshop_<appId>.acf avec titre, taille et date de mise à jour', () => {
    const mods = parseAppWorkshopAcf(SAMPLE_ACF);
    expect(mods).toHaveLength(2);
    expect(mods[0]).toMatchObject({
      id: '2980142101',
      title: 'Custom Knight',
      size: 48_200_000,
      url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=2980142101',
    });
    expect(mods[1]).toMatchObject({
      id: '2980142102',
      title: 'Mod #2980142102',
      size: 3_400_000,
    });
  });

  it('compte et lit les mods depuis steamapps/workshop', async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-ws-'));
    const wsDir = path.join(tmpDir, 'steamapps', 'workshop');
    await mkdir(wsDir, { recursive: true });
    await writeFile(path.join(wsDir, 'appworkshop_367520.acf'), SAMPLE_ACF, 'utf8');

    const counts = await readInstalledWorkshopCounts(tmpDir);
    expect(counts.get('367520')).toBe(2);

    const mods = await readGameWorkshopMods(tmpDir, '367520');
    expect(mods).toHaveLength(2);
    expect(mods[0].title).toBe('Custom Knight');
  });
});
