// Mac : signature « ad hoc » (sans certificat Apple) de l'appli avant la création du .dmg.
// Sans elle, macOS sur Apple Silicon refuse d'ouvrir l'appli (« endommagée »). Avec elle,
// l'utilisateur l'autorise une fois dans Réglages Système › Confidentialité et sécurité.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
};
