import { setLanguage } from '../src/shared/i18n';

// Les tests existants vérifient les textes français : l'interface des tests est en français.
// Les tests de l'anglais choisissent la langue eux-mêmes.
setLanguage('fr');

// Le nouveau lanceur Epic se lit dans %LOCALAPPDATA% : les tests ne doivent jamais lire celui du vrai PC.
process.env.STEAMMM_EPIC_V2_DIR ??= `${process.cwd()}/test/fixtures/epic/no-such-eglv2-dir`;

// Sur les machines de GitHub, laisser plus de temps aux attentes de l'interface (findBy, waitFor) :
// un test d'interface qui attend 1 s échoue parfois sur Windows sans vrai bogue.
if (process.env.CI) {
  const { configure } = await import('@testing-library/dom');
  configure({ asyncUtilTimeout: 5_000 });
}
