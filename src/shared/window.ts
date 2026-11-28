// N° 39 : effet de verre Windows 11 (`backgroundMaterial` d'Electron : Mica / Acrylic).

export type GlassMaterial = 'off' | 'mica' | 'acrylic';
export const GLASS_MATERIALS: GlassMaterial[] = ['off', 'mica', 'acrylic'];

/** Windows 11 22H2 (build 22621) ou plus récent. `version` = « 10.0.22621 ». */
export function supportsBackgroundMaterial(platform: string, version: string): boolean {
  if (platform !== 'win32') return false;
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) return false;
  return Number(m[1]) >= 10 && Number(m[3]) >= 22621;
}
