/**
 * Outils Steam installés à côté des jeux (ce ne sont pas des jeux) : on ne les affiche pas.
 * Ils faussaient les stats (« temps non communiqué ») et le panneau des mises à jour.
 */
const TOOL_APP_IDS = new Set([
  '228980', // Steamworks Common Redistributables
  '250820', // SteamVR
  '1070560', // Steam Linux Runtime 1.0 (scout)
  '1391110', // Steam Linux Runtime 2.0 (soldier)
  '1628350', // Steam Linux Runtime 3.0 (sniper)
  '1493710', // Proton Experimental
  '2180100', // Proton Hotfix
  '1826330', // Proton EasyAntiCheat Runtime
  '1161040', // Proton BattlEye Runtime
]);

const TOOL_NAME = /^(Steamworks Common Redistributables|SteamVR( Beta)?|Steam Linux Runtime\b|Proton\b|Steam Audio\b|Steamworks SDK)/i;

export function isSteamTool(appId: string, name?: string): boolean {
  return TOOL_APP_IDS.has(appId) || (!!name && TOOL_NAME.test(name.trim()));
}
