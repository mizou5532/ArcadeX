import { useEffect, useState } from 'react';
import { SyncCard } from '../components/SyncCard';
import { StoresCard } from '../components/StoresCard';
import { PlatformAccountsCard } from '../components/PlatformAccountsCard';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, CheckCircle2, ExternalLink, FolderOpen, Gamepad2, HardDriveDownload, Layers, LogOut, Sparkles, Trash2, Zap } from 'lucide-react';
import type { AppUpdateState, DiagnosticRecordingState, GameBarGuideStatus, SettingsView, SystemPrefs } from '@shared/types';
import { api } from '../bridge';
import { DetailLayoutEditor } from '../components/DetailLayoutEditor';
import { formatStoreCents } from '../components/StoreShared';
import { LanguagePicker } from '../components/LanguagePicker';
import { DiagnosticModal } from '../components/DiagnosticModal';
import { FriendAvatar } from '../components/FriendsButton';
import { GamepadTesterModal } from '../components/GamepadTesterModal';
import { useAppUpdate, useFriends, useLibrary, useSettings, useToast } from '../hooks';
import { actionErrorMessage } from '../toast';
import { ACCENTS, DENSITIES, GLASSES, MOTIONS, STORE_PALETTES, THEMES, ZOOMS, setAppearance, useAppearance, type AccentId, type Appearance, type ThemeId } from '../appearance';
import { GROUP_PRIORITIES, clearAllGroupOverrides, setGameGrouping, useGameGrouping } from '../game-grouping';
import { t } from '@shared/i18n';

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function appUpdateText(s: AppUpdateState): string {
  switch (s.status) {
    case 'unsupported':
      return t("Mises à jour automatiques disponibles dans l'appli installée");
    case 'idle':
      return t('ArcadeX recherche les nouvelles versions au démarrage, puis toutes les heures et quand tu reviens dans l’appli.');
    case 'checking':
      return t('Recherche de mises à jour…');
    case 'not-available':
      return t('ArcadeX est à jour');
    case 'available':
      return t("ArcadeX {version} est disponible : clique sur « Nouvelle version » en haut pour l'installer.", { version: s.version ?? '' });
    case 'downloading':
      return t('Téléchargement d’ArcadeX {version}… {pct} %', { version: s.version ?? '', pct: Math.round(s.percent ?? 0) });
    case 'downloaded':
      return t("ArcadeX {version} est prêt : redémarre pour l'installer.", { version: s.version ?? '' });
    case 'error':
      return s.error ?? t('La mise à jour a échoué.');
  }
}

const PILL = (on: boolean) =>
  `h-9 cursor-pointer rounded-full border px-3.5 text-[13px] font-semibold transition-colors ${on ? 'border-accent bg-accent/10 text-text' : 'border-fg/10 text-soft hover:border-fg/25'}`;

function AppearanceSwitch({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold text-text">{label}</span>
        <span className="text-xs text-subtle">{hint}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={on}
        onClick={() => onChange(!on)}
        className={`relative h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors ${on ? 'bg-accent' : 'bg-fg/15'}`}
      >
        <span className={`block h-5 w-5 rounded-full bg-on-light transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
      </button>
    </div>
  );
}

const INPUT_CLS =
  'h-11 w-full rounded-[12px] border border-fg/12 bg-bg px-3.5 text-sm text-text outline-none placeholder:text-muted focus:border-accent';

export default function Settings() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const isWelcome = params.get('welcome') === '1';
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: settings } = useSettings();
  const { data: library } = useLibrary();
  const nicknamesFound = useFriends().data?.nicknamesFound;
  const { data: appUpdate } = useAppUpdate();
  const [cefBusy, setCefBusy] = useState(false);

  // Steam state
  const [steamProfile, setSteamProfile] = useState('');
  const [steamProfileDirty, setSteamProfileDirty] = useState(false);
  const [steamApiKey, setSteamApiKey] = useState('');
  const [steamBusy, setSteamBusy] = useState(false);
  const [steamProfileErr, setSteamProfileErr] = useState<string | null>(null);
  const [steamKeyErr, setSteamKeyErr] = useState<string | null>(null);
  const [steamGeneralErr, setSteamGeneralErr] = useState<string | null>(null);

  // Epic state
  const [epicBusy, setEpicBusy] = useState(false);
  const [showEpicCode, setShowEpicCode] = useState(false);
  const [epicCode, setEpicCode] = useState('');
  const [epicErr, setEpicErr] = useState<string | null>(null);

  // IGDB state
  const [igdbId, setIgdbId] = useState('');
  const [igdbSecret, setIgdbSecret] = useState('');
  const [igdbBusy, setIgdbBusy] = useState(false);
  const [igdbErr, setIgdbErr] = useState<string | null>(null);
  const [detailEditorOpen, setDetailEditorOpen] = useState(false);
  const [testerOpen, setTesterOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagRecording, setDiagRecording] = useState<DiagnosticRecordingState>({
    recording: false,
    startedAt: null,
    category: 'lag',
    sampleCount: 0,
  });
  const [gameBarStatus, setGameBarStatus] = useState<GameBarGuideStatus | null>(null);
  useEffect(() => {
    let alive = true;
    void api.getDiagnosticState().then((s) => alive && setDiagRecording(s)).catch(() => undefined);
    void api.getGameBarStatus().then((st) => alive && setGameBarStatus(st)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  // N° 38 : intégration Windows
  const [systemPrefs, setSystemPrefs] = useState<SystemPrefs | null>(null);
  const isMac = api.platform() === 'darwin';
  useEffect(() => {
    let alive = true;
    void api.getSystemPrefs().then((p) => alive && setSystemPrefs(p)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const changeSystem = (patch: Partial<Omit<SystemPrefs, 'supported'>>) => {
    void api
      .setSystemPrefs(patch)
      .then((next) => {
        setSystemPrefs(next);
        queryClient.setQueryData(['system-prefs'], next);
      })
      .catch(() => toast(t("L'action a échoué. Réessaie.")));
  };
  // N° 35 : SteamGridDB
  const [sgdbKey, setSgdbKey] = useState('');
  const [sgdbBusy, setSgdbBusy] = useState(false);
  // Boutique / IsThereAnyDeal
  const [itadKey, setItadKey] = useState('');
  const [itadBusy, setItadBusy] = useState(false);

  // Défilement automatique vers la carte demandée (ex. /settings#itad depuis la Boutique).
  useEffect(() => {
    const hash = location.hash.replace(/^#/, '');
    if (!hash) return;
    const id = window.requestAnimationFrame(() => {
      const el = document.getElementById(hash);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [location.hash]);

  // Apparence (n° 30) : appliquée et retenue immédiatement
  const appearance = useAppearance();
  const updateAppearance = (patch: Partial<Appearance>) => setAppearance({ ...appearance, ...patch });
  const chooseTheme = (theme: ThemeId) => updateAppearance({ theme });
  const chooseAccent = (accent: AccentId) => updateAppearance({ accent });

  // Regroupement des doublons et éditions
  const grouping = useGameGrouping();
  const overrideCount = Object.keys(grouping.primaryOverrides).length;

  // Cache confirmation
  const [confirmClear, setConfirmClear] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);

  useEffect(() => {
    if (steamProfileDirty || !settings) return;
    const initial = settings.steam.steamId ?? settings.steam.detectedSteamId ?? '';
    if (initial) setSteamProfile(initial);
  }, [settings, steamProfileDirty]);

  const applySettings = (next: SettingsView) => {
    queryClient.setQueryData(['settings'], next);
    void queryClient.invalidateQueries({ queryKey: ['library'] });
  };

  const handleSaveSteam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSteamProfileErr(null);
    setSteamKeyErr(null);
    setSteamGeneralErr(null);
    if (!steamProfile.trim()) {
      setSteamProfileErr(t('Indique ton lien de profil ou ton SteamID.'));
      return;
    }
    if (!steamApiKey.trim()) {
      setSteamKeyErr(t('Indique ta clé API Steam.'));
      return;
    }
    setSteamBusy(true);
    try {
      const next = await api.saveSteam({ apiKey: steamApiKey.trim(), profile: steamProfile.trim() });
      applySettings(next);
      setSteamApiKey('');
      toast(t('Compte Steam enregistré'));
    } catch (err) {
      const m = errMsg(err);
      if (m.includes('bad-key')) setSteamKeyErr(t('Clé API refusée par Steam'));
      else if (m.includes('profile-not-found')) setSteamProfileErr(t('Profil Steam introuvable'));
      else if (m.includes('network')) setSteamGeneralErr(t('Impossible de joindre Steam. Vérifie ta connexion.'));
      else setSteamGeneralErr(m);
    } finally {
      setSteamBusy(false);
    }
  };

  const handleEpicLogin = async () => {
    setEpicErr(null);
    setEpicBusy(true);
    try {
      const next = await api.epicLogin();
      applySettings(next);
      toast(t('Compte Epic connecté'));
    } catch (err) {
      const m = errMsg(err);
      if (m.includes(t('Connexion annulée'))) setEpicErr(t('Connexion annulée.'));
      else if (m.includes('invalid-code')) setEpicErr(t('Code Epic invalide ou expiré.'));
      else if (m.includes('network')) setEpicErr(t('Impossible de joindre Epic Games.'));
      else setEpicErr(m);
    } finally {
      setEpicBusy(false);
    }
  };

  const handleEpicCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setEpicErr(null);
    if (!epicCode.trim()) {
      setEpicErr(t('Colle le code ou le JSON renvoyé par Epic.'));
      return;
    }
    setEpicBusy(true);
    try {
      const next = await api.epicLoginWithCode(epicCode);
      applySettings(next);
      setEpicCode('');
      setShowEpicCode(false);
      toast(t('Compte Epic connecté'));
    } catch (err) {
      const m = errMsg(err);
      if (m.includes('invalid-code')) setEpicErr(t('Code Epic invalide ou expiré.'));
      else if (m.includes('network')) setEpicErr(t('Impossible de joindre Epic Games.'));
      else setEpicErr(m);
    } finally {
      setEpicBusy(false);
    }
  };

  const handleEpicLogout = async () => {
    setEpicErr(null);
    setEpicBusy(true);
    try {
      const next = await api.epicLogout();
      applySettings(next);
      toast(t('Compte Epic déconnecté'));
    } catch (err) {
      setEpicErr(errMsg(err));
    } finally {
      setEpicBusy(false);
    }
  };

  const handleSaveIgdb = async (e: React.FormEvent) => {
    e.preventDefault();
    setIgdbErr(null);
    if (!igdbId.trim() || !igdbSecret.trim()) {
      setIgdbErr(t('Renseigne le Client ID et le Client Secret Twitch.'));
      return;
    }
    setIgdbBusy(true);
    try {
      const next = await api.saveIgdb({ clientId: igdbId.trim(), clientSecret: igdbSecret.trim() });
      applySettings(next);
      setIgdbSecret('');
      toast(t('Identifiants IGDB enregistrés'));
    } catch (err) {
      setIgdbErr(errMsg(err));
    } finally {
      setIgdbBusy(false);
    }
  };

  const handleSaveSgdb = async (key: string) => {
    setSgdbBusy(true);
    try {
      applySettings(await api.saveSteamGridDb(key));
      setSgdbKey('');
      toast(key ? t('Clé SteamGridDB enregistrée') : t('Clé SteamGridDB retirée'));
    } catch (err) {
      toast(errMsg(err));
    } finally {
      setSgdbBusy(false);
    }
  };

  const handleSaveItad = async (key: string) => {
    setItadBusy(true);
    try {
      applySettings(await api.saveItadKey(key));
      setItadKey('');
      for (const queryKey of [
        ['store-shops'],
        ['store-deals'],
        ['store-friend-deals'],
        ['store-free-games'],
        ['store-bundles'],
        ['store-game'],
        ['historical-lows'],
        ['wishlist'],
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      toast(key ? t('Clé IsThereAnyDeal enregistrée') : t('Clé IsThereAnyDeal retirée'));
    } catch (err) {
      const m = errMsg(err);
      toast(
        m.includes('invalid-itad-key')
          ? t('Clé IsThereAnyDeal invalide : copie uniquement la clé sans espace ni retour à la ligne.')
          : m,
      );
    } finally {
      setItadBusy(false);
    }
  };

  const handleToggleDemo = async (on: boolean) => {
    setDemoBusy(true);
    try {
      const next = await api.setDemo(on);
      applySettings(next);
      toast(on ? t('Mode démo activé') : t('Mode démo désactivé'));
      if (isWelcome && on) navigate('/');
    } catch (err) {
      toast(errMsg(err));
    } finally {
      setDemoBusy(false);
    }
  };

  const handleClearCache = async () => {
    try {
      await api.clearCache();
      setConfirmClear(false);
      toast(t('Cache vidé (favoris et collections conservés)'));
    } catch (err) {
      toast(errMsg(err));
    }
  };

  const handleCheckAppUpdate = async () => {
    try {
      queryClient.setQueryData(['appUpdate'], await api.checkAppUpdate());
    } catch (err) {
      toast(errMsg(err));
    }
  };

  const canEnterLibrary = Boolean(settings?.steam.configured || settings?.epic.loggedIn || settings?.demo);

  const appearanceSection = (
    <section aria-label={t('Apparence')} className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7">
      <div className="flex flex-col gap-0.5">
        <h2 className="m-0 font-display text-xl font-extrabold">{t('Apparence')}</h2>
        <p className="m-0 text-xs text-subtle">{t("Thème et couleur s'appliquent tout de suite à toute l'appli.")}</p>
      </div>
      <div role="radiogroup" aria-label={t('Thème')} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {THEMES.map((t) => {
          const selected = appearance.theme === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${t.label} : ${t.description}`}
              onClick={() => chooseTheme(t.id)}
              className={`flex cursor-pointer flex-col gap-2 rounded-[18px] border p-2 text-left transition-colors ${
                selected ? 'border-accent ring-2 ring-accent/40' : 'border-fg/10 hover:border-fg/25'
              }`}
            >
              {/* Aperçu dessiné avec les vrais jetons du thème */}
              {t.id === 'brume' ? (
                <div data-theme={t.id} className="flex h-[92px] overflow-hidden rounded-[12px] bg-bg" aria-hidden>
                  <div className="flex w-[30%] flex-col gap-1.5 border-r border-fg/10 bg-popover p-2">
                    <span className="h-1.5 w-8 rounded-full bg-accent" />
                    <span className="h-2 w-full rounded bg-surface-2" />
                    <span className="h-1.5 w-3/4 rounded-full bg-muted/60" />
                    <span className="h-1.5 w-2/3 rounded-full bg-muted/45" />
                  </div>
                  <div className="flex flex-1 flex-col gap-1.5 p-2">
                    <div className="h-7 rounded-md bg-accent/85 p-1.5">
                      <span className="block h-1.5 w-10 rounded-full bg-on-accent/90" />
                    </div>
                    <div className="grid flex-1 grid-cols-3 gap-1">
                      <div className="rounded bg-surface shadow-xs" />
                      <div className="rounded bg-surface shadow-xs" />
                      <div className="rounded bg-surface shadow-xs" />
                    </div>
                  </div>
                </div>
              ) : (
                <div data-theme={t.id} className="flex h-[92px] flex-col gap-2 overflow-hidden rounded-[12px] bg-bg p-2.5" aria-hidden>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-10 rounded-full bg-text" />
                    <span className="ml-auto h-2 w-6 rounded-full bg-fg/15" />
                  </div>
                  <div className="flex flex-1 gap-1.5">
                    <div className="flex flex-1 flex-col gap-1 rounded-md bg-surface p-1.5">
                      <span className="h-1.5 w-3/4 rounded-full bg-subtle" />
                      <span className="h-1.5 w-1/2 rounded-full bg-muted" />
                    </div>
                    <div className="w-[34%] rounded-md bg-surface-2" />
                  </div>
                  <span className="h-3 w-12 rounded-full bg-accent" />
                </div>
              )}
              <span className="px-1 text-sm font-semibold text-text">{t.label}</span>
              <span className="px-1 pb-1 text-xs leading-snug text-subtle">{t.description}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-2.5">
        <span className="text-sm font-semibold text-text">{t("Couleur d'accent")}</span>
        <div role="radiogroup" aria-label={t("Couleur d'accent")} className="flex flex-wrap items-center gap-2.5">
          {ACCENTS.map((a) => {
            const selected = appearance.accent === a.id;
            // La pastille montre la vraie couleur : celle du thème, ou celle du bloc [data-accent].
            const scope =
              a.id === 'theme' ? { 'data-theme': appearance.theme } : a.id === 'auto' ? {} : { 'data-accent': a.id };
            // « Couleur du jeu » : pastille arc-en-ciel (la couleur dépend de chaque jeu).
            const swatchStyle =
              a.id === 'auto'
                ? { background: 'conic-gradient(var(--score-low), var(--score-mid), var(--recent), var(--steam), var(--score-low))' }
                : undefined;
            return (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={a.label}
                title={a.label}
                onClick={() => chooseAccent(a.id)}
                className={`flex h-10 cursor-pointer items-center gap-2 rounded-full border pl-1.5 pr-3.5 text-[13px] font-semibold transition-colors ${
                  selected ? 'border-accent bg-accent/10 text-text' : 'border-fg/10 text-soft hover:border-fg/25'
                }`}
              >
                <span {...scope} style={swatchStyle} className="h-7 w-7 rounded-full bg-accent" aria-hidden />
                {a.label}
              </button>
            );
          })}
        </div>
      </div>
      {/* Couleurs de la Boutique (demande du 21 déc.) : aperçu en direct avec les vraies couleurs de la palette. */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold text-text">{t('Couleurs de la Boutique')}</span>
          <span className="text-xs text-subtle">{t('Le haut de la Boutique, les pastilles de rabais et les liens. Le reste suit ton thème.')}</span>
        </div>
        <div className="flex flex-wrap items-start gap-4">
          <div
            data-store-palette={appearance.storePalette}
            data-testid="store-palette-preview"
            role="img"
            aria-label={t('Aperçu des couleurs de la Boutique')}
            className="store-swatch flex w-full max-w-[230px] shrink-0 flex-col gap-2 rounded-[16px] p-3.5 sm:w-[230px]"
          >
            <span className="font-display text-lg font-extrabold leading-none">{t('Boutique')}</span>
            <span className="store-band-soft inline-flex items-center gap-1 text-[11px] font-semibold">
              <Check size={12} strokeWidth={2.6} className="store-band-hi" aria-hidden />
              {t('Prix en $ CA')}
            </span>
            <span className="mt-1 inline-flex items-center gap-2">
              <span className="store-cut rounded-full px-2 py-1 text-[11px] font-extrabold">−75 %</span>
              <span className="text-sm font-extrabold tabular-nums">{formatStoreCents(1999)}</span>
            </span>
          </div>
          <div role="radiogroup" aria-label={t('Couleurs de la Boutique')} className="flex min-w-[min(200px,100%)] flex-1 flex-wrap items-center gap-2.5">
            {STORE_PALETTES.map((p) => {
              const selected = appearance.storePalette === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => updateAppearance({ storePalette: p.id })}
                  className={`flex h-11 cursor-pointer items-center gap-2 rounded-full border pl-1.5 pr-3.5 text-[13px] font-semibold transition-colors ${
                    selected ? 'border-accent bg-accent/10 text-text' : 'border-fg/10 text-soft hover:border-fg/25'
                  }`}
                >
                  <span data-store-palette={p.id} className="store-swatch relative h-8 w-8 rounded-full ring-1 ring-fg/15" aria-hidden>
                    <span className="store-cut absolute bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-full" />
                  </span>
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-2.5">
          <span className="text-sm font-semibold text-text">{t("Taille de l'interface")}</span>
          <div role="radiogroup" aria-label={t("Taille de l'interface")} className="flex flex-wrap gap-2">
            {ZOOMS.map((z) => {
              const on = appearance.zoom === z;
              return (
                <button key={z} type="button" role="radio" aria-checked={on} onClick={() => updateAppearance({ zoom: z })} className={PILL(on)}>
                  {Math.round(z * 100)} %
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-col gap-2.5">
          <span className="text-sm font-semibold text-text">{t('Densité de la grille')}</span>
          <div role="radiogroup" aria-label={t('Densité de la grille')} className="flex flex-wrap gap-2">
            {DENSITIES.map((d) => {
              const on = appearance.density === d.id;
              return (
                <button key={d.id} type="button" role="radio" aria-checked={on} onClick={() => updateAppearance({ density: d.id })} className={PILL(on)}>
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <span className="text-sm font-semibold text-text">{t('Animations')}</span>
        <div role="radiogroup" aria-label={t('Animations')} className="flex flex-wrap gap-2">
          {MOTIONS.map((m) => {
            const on = appearance.motion === m.id;
            return (
              <button key={m.id} type="button" role="radio" aria-checked={on} onClick={() => updateAppearance({ motion: m.id })} className={PILL(on)}>
                {m.label}
              </button>
            );
          })}
        </div>
      </div>
      {api.windowMaterialSupported() && (
        <div className="flex flex-col gap-2.5">
          <span className="text-sm font-semibold text-text">{t('Effet de verre Windows 11')}</span>
          <div role="radiogroup" aria-label={t('Effet de verre Windows 11')} className="flex flex-wrap gap-2">
            {GLASSES.map((g) => {
              const on = appearance.glass === g.id;
              return (
                <button key={g.id} type="button" role="radio" aria-checked={on} onClick={() => updateAppearance({ glass: g.id })} className={PILL(on)}>
                  {g.label}
                </button>
              );
            })}
          </div>
          <span className="text-xs text-subtle">{t('Le fond de Windows (fond d’écran teinté) transparaît derrière ArcadeX. Mica est discret, Acrylique plus flou et plus transparent.')}</span>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold text-text">{t('Fiche de jeu')}</span>
          <span className="text-xs text-subtle">{t('Sections affichées, leur ordre et celles repliées par défaut.')}</span>
        </div>
        <button
          type="button"
          onClick={() => setDetailEditorOpen(true)}
          className="ghost h-10 cursor-pointer rounded-full border border-fg/15 px-4 text-sm font-semibold text-text"
        >
          {t('Personnaliser la fiche')}
        </button>
      </div>
      <div className="flex flex-col gap-3">
        <AppearanceSwitch
          label={t('Ambiance aux couleurs du jeu')}
          hint={t('Halo de la couleur du jeu sur les bannières et les fiches, et image floutée de ton dernier jeu en fond de la Bibliothèque et des Stats.')}
          on={appearance.ambient}
          onChange={(ambient) => updateAppearance({ ambient })}
        />
        <AppearanceSwitch
          label={t('Effet 3D au survol des jaquettes')}
          hint={t("La jaquette s'incline et un reflet suit la souris (sans effet si les animations sont réduites).")}
          on={appearance.tilt}
          onChange={(tilt) => updateAppearance({ tilt })}
        />
        <AppearanceSwitch
          label={t('Flou et transparence')}
          hint={t("Désactive-les si l'appli te semble lente : les panneaux deviennent opaques.")}
          on={appearance.blur}
          onChange={(blur) => updateAppearance({ blur })}
        />
        <AppearanceSwitch
          label={t('Bande-annonce en fond de fiche')}
          hint={t("Lance la vidéo Steam muette en boucle après 2 secondes quand tu ouvres la fiche d'un jeu.")}
          on={appearance.trailers}
          onChange={(trailers) => updateAppearance({ trailers })}
        />
      </div>
    </section>
  );

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-7 px-8 pb-20 pt-9">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 font-display text-[40px] font-extrabold leading-none tracking-[-0.02em]">
            {isWelcome ? t('Bienvenue dans ArcadeX') : t('Réglages')}
          </h1>
          <p className="m-0 text-[15px] text-subtle">
            {isWelcome
              ? t('Connecte tes comptes Steam et Epic en quelques instants, ou explore directement avec le mode démo.')
              : t('Comptes connectés, enrichissement des notes et gestion du cache.')}
          </p>
        </div>

        {isWelcome && (
          <div className="flex flex-wrap gap-3">
            {canEnterLibrary ? (
              <button
                type="button"
                onClick={() => navigate('/')}
                className="h-11 cursor-pointer rounded-full bg-accent px-6 text-sm font-bold text-on-accent transition-transform hover:scale-[1.03]"
              >
                {t('Accéder à ma bibliothèque →')}
              </button>
            ) : (
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => void handleToggleDemo(true)}
                className="ghost inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface px-5 text-sm font-semibold text-text"
              >
                <Sparkles size={16} className="text-accent-ink" aria-hidden />
                {t('Essayer en mode démo')}
              </button>
            )}
          </div>
        )}
      </div>

      <LanguagePicker />

      {!isWelcome && appearanceSection}

      {!isWelcome && (
        <section
          aria-label={t('Doublons et versions')}
          className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7"
        >
          <div className="flex items-center gap-3.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent/15 text-accent-ink">
              <Layers size={18} aria-hidden />
            </span>
            <div>
              <h2 className="m-0 font-display text-xl font-extrabold">{t('Doublons et versions')}</h2>
              <p className="m-0 text-xs text-subtle">
                {t('Réunit les jeux possédés sur plusieurs plateformes ou en plusieurs éditions (Enhanced, Remastered, Legacy…) sur une seule fiche.')}
              </p>
            </div>
          </div>

          <AppearanceSwitch
            label={t("Regrouper les doublons et versions d'un même jeu")}
            hint={t("Une seule jaquette par jeu dans l'Accueil, la Bibliothèque, la recherche et le Mode salon, avec un sélecteur de version sur la fiche.")}
            on={grouping.enabled}
            onChange={(enabled) => setGameGrouping({ ...grouping, enabled })}
          />

          {grouping.enabled && (
            <div className="flex flex-col gap-2.5">
              <span className="text-sm font-semibold text-text">{t('Version mise en avant par défaut')}</span>
              <div role="radiogroup" aria-label={t('Version mise en avant par défaut')} className="flex flex-wrap gap-2">
                {GROUP_PRIORITIES.map((p) => {
                  const on = grouping.priority === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      title={p.hint}
                      onClick={() => setGameGrouping({ ...grouping, priority: p.id })}
                      className={PILL(on)}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-subtle">
                {GROUP_PRIORITIES.find((p) => p.id === grouping.priority)?.hint}{t(". Tu peux aussi choisir une version précise sur la fiche d'un jeu.")}
              </span>
            </div>
          )}

          {overrideCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-fg/[.08] bg-fg/[.03] px-4 py-3">
              <span className="text-xs text-subtle">
                {overrideCount === 1
                  ? t('1 jeu a une version principale choisie manuellement.')
                  : t('{overrideCount} jeux ont une version principale choisie manuellement.', { overrideCount })}
              </span>
              <button
                type="button"
                onClick={() => {
                  clearAllGroupOverrides();
                  toast(t('Choix par jeu réinitialisés'));
                }}
                className="ghost h-8 cursor-pointer rounded-full border border-fg/12 px-3 text-xs font-semibold text-text"
              >
                {t('Réinitialiser')}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Step 1: Steam */}
      <section className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent font-display text-base font-extrabold text-on-accent">
              1
            </span>
            <div>
              <h2 className="m-0 font-display text-xl font-extrabold">Steam</h2>
              <p className="m-0 text-xs text-subtle">{t('Jeux possédés, temps de jeu, succès et actus')}</p>
            </div>
          </div>

          {settings?.steam.configured && (
            <span className="inline-flex items-center gap-2 rounded-full bg-recent/15 py-1 pl-1.5 pr-3 text-xs font-semibold text-recent">
              {settings.steam.avatarUrl && !settings.demo ? (
                <FriendAvatar name={settings.steam.personaName || 'Steam'} url={settings.steam.avatarUrl} size={22} />
              ) : (
                <CheckCircle2 size={14} className="ml-1.5" aria-hidden />
              )}
              {t('Connecté')}{settings.steam.personaName ? ` · ${settings.steam.personaName}` : ''}
            </span>
          )}
        </div>

        <form onSubmit={(e) => void handleSaveSteam(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="steam-profile" className="text-sm font-semibold text-text">
                {t('Profil Steam (lien ou SteamID)')}
              </label>
              <input
                id="steam-profile"
                type="text"
                value={steamProfile}
                onChange={(e) => {
                  setSteamProfile(e.target.value);
                  setSteamProfileDirty(true);
                  setSteamProfileErr(null);
                }}
                placeholder={t('https://steamcommunity.com/id/… ou 7656119…')}
                className={INPUT_CLS}
              />
              {steamProfileErr && (
                <span role="alert" className="text-xs font-medium text-red-400">
                  {steamProfileErr}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="steam-apikey" className="text-sm font-semibold text-text">
                {t('Clé API')}
              </label>
              <input
                id="steam-apikey"
                type="password"
                value={steamApiKey}
                onChange={(e) => {
                  setSteamApiKey(e.target.value);
                  setSteamKeyErr(null);
                }}
                placeholder={settings?.steam.configured ? t('•••••••• (laisser vide pour conserver)') : t('Ta clé Steam Web API')}
                className={INPUT_CLS}
              />
              {steamKeyErr && (
                <span role="alert" className="text-xs font-medium text-red-400">
                  {steamKeyErr}
                </span>
              )}
            </div>
          </div>

          {steamGeneralErr && (
            <span role="alert" className="text-xs font-medium text-red-400">
              {steamGeneralErr}
            </span>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-col gap-1 text-xs text-subtle">
              <a
                href="https://steamcommunity.com/dev/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-steam hover:underline"
              >
                {t('Créer une clé API Steam')}
                <ExternalLink size={12} aria-hidden />
              </a>
              <span>{t('Mets « Détails du jeu » en public dans tes paramètres de confidentialité Steam.')}</span>
            </div>

            <button
              type="submit"
              disabled={steamBusy}
              className="h-11 cursor-pointer rounded-full bg-accent px-6 text-sm font-bold text-on-accent transition-transform hover:scale-[1.02] disabled:opacity-60"
            >
              {steamBusy ? t('Vérification…') : t('Enregistrer Steam')}
            </button>
          </div>
        </form>

        {!isWelcome && settings?.steam.configured && systemPrefs && (
          <AppearanceSwitch
            label={t('Afficher mes amis Steam')}
            hint={t('Qui est en ligne et à quoi chacun joue (barre du haut), tes amis sur les fiches de jeu et la page Amis')}
            on={systemPrefs.showFriends !== false}
            onChange={(on) => {
              changeSystem({ showFriends: on });
              void queryClient.invalidateQueries({ queryKey: ['gameFriends'] });
            }}
          />
        )}
      </section>

      {/* Step 2: Epic */}
      <section className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 font-display text-base font-extrabold text-text">
              2
            </span>
            <div>
              <h2 className="m-0 font-display text-xl font-extrabold">
                Epic Games <span className="text-sm font-medium text-subtle">{t('(facultatif)')}</span>
              </h2>
              <p className="m-0 text-xs text-subtle">
                {t('Bibliothèque complète et détection des mises à jour (les jeux installés sont déjà détectés sans connexion)')}
              </p>
            </div>
          </div>

          {settings?.epic.loggedIn && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-recent/15 px-3 py-1 text-xs font-semibold text-recent">
              <CheckCircle2 size={14} aria-hidden />
              {t('Connecté en tant que')}{' '} {settings.epic.displayName || 'Epic'}
            </span>
          )}
        </div>

        {settings?.epic.loggedIn ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-soft">
              {t('Synchronisation complète de ta bibliothèque Epic activée.')}
            </span>
            <button
              type="button"
              disabled={epicBusy}
              onClick={() => void handleEpicLogout()}
              className="ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/12 px-4 text-sm font-semibold text-text"
            >
              <LogOut size={15} aria-hidden />
              {t('Se déconnecter')}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={epicBusy}
                onClick={() => void handleEpicLogin()}
                className="h-11 cursor-pointer rounded-full bg-text px-5 text-sm font-bold text-on-light transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {epicBusy ? t('Connexion…') : t('Se connecter à Epic')}
              </button>
              <button
                type="button"
                onClick={() => setShowEpicCode((v) => !v)}
                className="ghost h-11 cursor-pointer rounded-full border border-fg/12 px-5 text-sm font-semibold text-text"
              >
                {t('Coller le code')}
              </button>
            </div>

            {showEpicCode && (
              <form onSubmit={(e) => void handleEpicCode(e)} className="flex flex-col gap-2.5 rounded-[16px] bg-bg/60 p-4">
                <label htmlFor="epic-code" className="text-sm font-semibold text-text">
                  {t('Code d’autorisation Epic')}
                </label>
                <div className="flex flex-wrap gap-2.5">
                  <input
                    id="epic-code"
                    type="text"
                    value={epicCode}
                    onChange={(e) => {
                      setEpicCode(e.target.value);
                      setEpicErr(null);
                    }}
                    placeholder={t('Colle le code brut ou le JSON {"authorizationCode":"…"}')}
                    className={`${INPUT_CLS} flex-1`}
                  />
                  <button
                    type="submit"
                    disabled={epicBusy}
                    className="h-11 cursor-pointer rounded-full bg-accent px-5 text-sm font-bold text-on-accent disabled:opacity-60"
                  >
                    {t('Valider le code')}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {epicErr && (
          <span role="alert" className="text-xs font-medium text-red-400">
            {epicErr}
          </span>
        )}
      </section>

      {/* Step 3: IGDB */}
      <section className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 font-display text-base font-extrabold text-text">
              3
            </span>
            <div>
              <h2 className="m-0 font-display text-xl font-extrabold">
                {t('Notes de la critique')}{' '} <span className="text-sm font-medium text-subtle">{t('(facultatif)')}</span>
              </h2>
              <p className="m-0 text-xs text-subtle">
                {t('IGDB complète les notes critiques absentes de Metacritic (notamment pour les jeux Epic)')}
              </p>
            </div>
          </div>

          {settings?.igdb.configured && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-recent/15 px-3 py-1 text-xs font-semibold text-recent">
              <CheckCircle2 size={14} aria-hidden />
              {t('Configuré')}
            </span>
          )}
        </div>

        <form onSubmit={(e) => void handleSaveIgdb(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="igdb-id" className="text-sm font-semibold text-text">
                {t('Client ID Twitch')}
              </label>
              <input
                id="igdb-id"
                type="text"
                value={igdbId}
                onChange={(e) => {
                  setIgdbId(e.target.value);
                  setIgdbErr(null);
                }}
                placeholder="Client ID"
                className={INPUT_CLS}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="igdb-secret" className="text-sm font-semibold text-text">
                {t('Client Secret Twitch')}
              </label>
              <input
                id="igdb-secret"
                type="password"
                value={igdbSecret}
                onChange={(e) => {
                  setIgdbSecret(e.target.value);
                  setIgdbErr(null);
                }}
                placeholder={t('Client Secret')}
                className={INPUT_CLS}
              />
            </div>
          </div>

          {igdbErr && (
            <span role="alert" className="text-xs font-medium text-red-400">
              {igdbErr}
            </span>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4">
            <a
              href="https://dev.twitch.tv/console/apps"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-steam hover:underline"
            >
              {t('Créer une appli sur la console Twitch')}
              <ExternalLink size={12} aria-hidden />
            </a>

            <button
              type="submit"
              disabled={igdbBusy}
              className="ghost h-11 cursor-pointer rounded-full border border-fg/15 px-5 text-sm font-semibold text-text disabled:opacity-60"
            >
              {igdbBusy ? t('Enregistrement…') : t('Enregistrer IGDB')}
            </button>
          </div>
        </form>
      </section>

      {/* Connecteurs : Xbox, Riot, Battle.net… et jeux ajoutés à la main */}
      {!isWelcome && <StoresCard />}
      {!isWelcome && <PlatformAccountsCard />}

      {/* N° 35 : SteamGridDB (images personnalisées) */}
      <section aria-labelledby="sgdb-title" className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="sgdb-title" className="m-0 font-display text-xl font-extrabold">
              {t('Images personnalisées')}{' '} <span className="text-sm font-medium text-subtle">{t('(facultatif)')}</span>
            </h2>
            <p className="m-0 text-xs text-subtle">
              {t('Une clé SteamGridDB permet de choisir d’autres jaquettes, bannières et logos (clic droit sur un jeu › « Personnaliser les images… »). Sans clé, tu peux toujours utiliser tes propres fichiers.')}
            </p>
          </div>
          {settings?.steamgriddb?.configured && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-recent/15 px-3 py-1 text-xs font-semibold text-recent">
              <CheckCircle2 size={14} aria-hidden />
              {t('Configuré')}
            </span>
          )}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (sgdbKey.trim()) void handleSaveSgdb(sgdbKey.trim());
          }}
          className="flex flex-col gap-4"
        >
          {!settings?.steamgriddb?.configured && (
            <ol aria-label={t('Obtenir une clé SteamGridDB, pas à pas')} className="m-0 flex list-none flex-col gap-2.5 rounded-[14px] border border-fg/[.06] bg-fg/[.03] p-4 text-sm text-soft">
              {[
                <>{t('Clique sur')}{' '} <strong className="text-text">{t('« Obtenir une clé sur SteamGridDB »')}</strong> {' '}{t("(en bas) : le site s'ouvre dans ton navigateur. C'est gratuit.")}</>,
                <>{t('En haut à droite, clique sur')}{' '} <strong className="text-text">{t('Login')}</strong>{t(', puis')}{' '} <strong className="text-text">{t('« Sign in through Steam »')}</strong> {' '}{t(': tu te connectes avec ton compte Steam habituel, aucun nouveau mot de passe.')}</>,
                <>{t('Tu arrives sur la page')}{' '} <strong className="text-text">{t('API')}</strong> {' '}{t('de tes préférences (sinon : ton avatar › Preferences › API). Clique sur')}{' '} <strong className="text-text">{t('« Generate API Key »')}</strong>.</>,
                <>{t('Copie la clé affichée, colle-la dans le champ ci-dessous, puis')}{' '} <strong className="text-text">{t('« Enregistrer la clé »')}</strong>{t('. Ensuite : clic droit sur un jeu › « Personnaliser les images… ».')}</>,
              ].map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent/15 text-xs font-bold text-accent-ink">{i + 1}</span>
                  <span className="pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sgdb-key" className="text-sm font-semibold text-text">
              {t('Clé SteamGridDB')}
            </label>
            <input
              id="sgdb-key"
              type="password"
              value={sgdbKey}
              onChange={(e) => setSgdbKey(e.target.value)}
              placeholder={settings?.steamgriddb?.configured ? t('•••••••• (enregistrée)') : t('Ta clé SteamGridDB')}
              className={INPUT_CLS}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <a
              href="https://www.steamgriddb.com/profile/preferences/api"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-steam hover:underline"
            >
              {t('Obtenir une clé sur SteamGridDB')}
              <ExternalLink size={12} aria-hidden />
            </a>
            <div className="flex items-center gap-2">
              {settings?.steamgriddb?.configured && (
                <button
                  type="button"
                  disabled={sgdbBusy}
                  onClick={() => void handleSaveSgdb('')}
                  className="ghost h-11 cursor-pointer rounded-full px-4 text-sm font-semibold text-subtle disabled:opacity-60"
                >
                  {t('Retirer la clé')}
                </button>
              )}
              <button
                type="submit"
                disabled={sgdbBusy || !sgdbKey.trim()}
                className="ghost h-11 cursor-pointer rounded-full border border-fg/15 px-5 text-sm font-semibold text-text disabled:opacity-60"
              >
                {sgdbBusy ? t('Enregistrement…') : t('Enregistrer la clé')}
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Boutique et comparateur de prix */}
      <section id="itad" aria-labelledby="itad-title" className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="itad-title" className="m-0 font-display text-xl font-extrabold">
              {t('Boutique et comparateur de prix')}{' '}
              <span className="text-sm font-medium text-subtle">{t('(facultatif)')}</span>
            </h2>
            <p className="m-0 text-xs text-subtle">
              {t('La Boutique fonctionne déjà sans aucune clé (soldes sur les boutiques des lanceurs, plus bas historique, jeux gratuits et bundles). Steam, GOG et Ubisoft montrent leur vrai prix canadien ; pour les autres, « Voir le prix » ouvre la boutique.')}
            </p>
          </div>
          {settings?.itad?.configured ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-recent/15 px-3 py-1 text-xs font-semibold text-recent">
              <CheckCircle2 size={14} aria-hidden />
              {t('Clé IsThereAnyDeal active')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-recent/15 px-3 py-1 text-xs font-semibold text-recent">
              <CheckCircle2 size={14} aria-hidden />
              {t('Actif sans clé')}
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (itadKey.trim()) void handleSaveItad(itadKey.trim());
          }}
          className="flex flex-col gap-4"
        >
          {!settings?.itad?.configured && (
            <div className="rounded-[14px] border border-fg/[.06] bg-fg/[.03] p-4 text-xs leading-relaxed text-soft">
              <strong className="font-semibold text-text">{t('Bonus facultatif (IsThereAnyDeal) :')}</strong>{' '}
              {t('si tu possèdes déjà une clé IsThereAnyDeal, tu peux la coller ci-dessous pour avoir les prix canadiens exacts sur chaque boutique. Sinon, rien à faire : IsThereAnyDeal a mis sur pause la création de nouvelles clés jusqu’au début 2027 et ArcadeX fonctionne très bien sans.')}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="itad-key" className="text-sm font-semibold text-text">
              {t('Clé IsThereAnyDeal')}
            </label>
            <input
              id="itad-key"
              type="password"
              value={itadKey}
              onChange={(e) => setItadKey(e.target.value)}
              placeholder={settings?.itad?.configured ? t('•••••••• (enregistrée)') : t('Ta clé IsThereAnyDeal (facultatif)')}
              className={INPUT_CLS}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <a
              href="https://isthereanydeal.com/apps/my/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-steam hover:underline"
            >
              {t('Voir mes clés sur IsThereAnyDeal')}
              <ExternalLink size={12} aria-hidden />
            </a>
            <div className="flex items-center gap-2">
              {settings?.itad?.configured && (
                <button
                  type="button"
                  disabled={itadBusy}
                  onClick={() => void handleSaveItad('')}
                  className="ghost h-11 cursor-pointer rounded-full px-4 text-sm font-semibold text-subtle disabled:opacity-60"
                >
                  {t('Retirer la clé')}
                </button>
              )}
              <button
                type="submit"
                disabled={itadBusy || !itadKey.trim()}
                className="ghost h-11 cursor-pointer rounded-full border border-fg/15 px-5 text-sm font-semibold text-text disabled:opacity-60"
              >
                {itadBusy ? t('Enregistrement…') : t('Enregistrer la clé')}
              </button>
            </div>
          </div>
        </form>

        {!isWelcome && systemPrefs && (
          <AppearanceSwitch
            label={t('Afficher la Boutique')}
            hint={t('Affiche l’onglet Boutique (soldes, jeux gratuits, bundles) et les prix en boutique dans la recherche rapide.')}
            on={systemPrefs.showStore !== false}
            onChange={(on) => changeSystem({ showStore: on })}
          />
        )}
      </section>

      {/* N° 38 : Windows */}
      {!isWelcome && systemPrefs?.supported && (
        <section aria-labelledby="system-title" className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7">
          <div>
            <h2 id="system-title" className="m-0 font-display text-xl font-extrabold">{isMac ? 'Mac' : 'Windows'}</h2>
            <p className="m-0 text-xs text-subtle">
              {isMac
                ? t('Clic droit sur l’icône d’ArcadeX dans le Dock ou dans la barre des menus pour lancer un jeu récent.')
                : t('Clic droit sur l’icône d’ArcadeX dans la barre des tâches ou dans la zone de notification pour lancer un jeu récent.')}
            </p>
          </div>
          <AppearanceSwitch
            label={isMac ? t('Ouvrir à la connexion') : t('Lancer au démarrage de Windows')}
            hint={isMac ? t('ArcadeX s’ouvre quand tu te connectes à ton Mac') : t('ArcadeX démarre avec Windows (caché dans la zone de notification si l’option ci-dessous est active)')}
            on={systemPrefs.launchAtStartup}
            onChange={(on) => changeSystem({ launchAtStartup: on })}
          />
          <AppearanceSwitch
            label={isMac ? t('Garder ArcadeX dans la barre des menus') : t('Garder ArcadeX dans la zone de notification')}
            hint={t('« Fermer » cache la fenêtre au lieu de quitter ; « Quitter » depuis l’icône')}
            on={systemPrefs.closeToTray}
            onChange={(on) => changeSystem({ closeToTray: on })}
          />
          <AppearanceSwitch
            label={t('Notifications')}
            hint={t('Prévenir quand la mise à jour d’un jeu est terminée')}
            on={systemPrefs.notifications}
            onChange={(on) => changeSystem({ notifications: on })}
          />
          <AppearanceSwitch
            label={t('Mettre en pause les mises à jour pendant le jeu')}
            hint={t('Suspend automatiquement les téléchargements gérés par ArcadeX dès qu’un jeu se lance et les reprend à la fin')}
            on={systemPrefs.autoPauseUpdates !== false}
            onChange={(on) => changeSystem({ autoPauseUpdates: on })}
          />
          <AppearanceSwitch
            label={t('Discord Rich Presence')}
            hint={t('Affiche le jeu en cours (nom, plateforme et temps écoulé) dans ton statut Discord local')}
            on={systemPrefs.discordRpc === true}
            onChange={(on) => changeSystem({ discordRpc: on })}
          />
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-semibold text-text">{t('Mise à jour des jeux Steam')}</span>
              <span className="text-xs text-subtle">
                {t('« Directe » demande à Steam de mettre le jeu à jour sans ouvrir sa fenêtre ; la progression s’affiche dans ArcadeX.')}
              </span>
            </div>
            <div role="radiogroup" aria-label={t('Mise à jour des jeux Steam')} className="flex flex-wrap gap-2">
              {([['direct', t('Directe (recommandé)')], ['downloads', t('Ouvrir les téléchargements de Steam')]] as const).map(([id, label]) => {
                const on = (systemPrefs.steamUpdateMode ?? 'direct') === id;
                return (
                  <button key={id} type="button" role="radio" aria-checked={on} onClick={() => changeSystem({ steamUpdateMode: id })} className={PILL(on)}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-fg/[.08] bg-fg/[.03] px-4 py-3">
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <Zap size={15} className="text-accent-ink" aria-hidden />
                <span className="text-sm font-semibold text-text">{t('Contrôle direct de Steam')}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    library?.downloads?.mode === 'cef'
                      ? 'bg-recent/15 text-recent'
                      : library?.downloads?.cefMarkerPresent
                        ? 'bg-accent/15 text-accent-ink'
                        : 'bg-fg/[.08] text-subtle'
                  }`}
                >
                  {library?.downloads?.mode === 'cef'
                    ? t('Connecté')
                    : library?.downloads?.cefMarkerPresent
                      ? t('Prêt (redémarrer Steam)')
                      : t('Désactivé')}
                </span>
              </div>
              <span className="text-xs text-subtle">
                {t('Crée le marqueur local')}{' '} <code>.cef-enable-remote-debugging</code> {' '}{t('pour piloter la file Steam instantanément (pause par jeu, priorité, réorganisation, débits réseau & disque exacts).')}
              </span>
              <span className="text-[11px] text-subtle/90">
                {t('Note : ouvre le port de débogage local de Steam (127.0.0.1:8080), accessible aux autres programmes de cet ordinateur. Désactiver retire le marqueur.')}
              </span>
              <span className="text-xs text-subtle" data-testid="steam-nicknames">
                {typeof nicknamesFound === 'number'
                  ? t('Surnoms d’amis Steam importés : {n}', { n: nicknamesFound })
                  : t('Sert aussi à importer les surnoms que tu donnes à tes amis dans Steam.')}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {library?.downloads?.mode === 'cef' || library?.downloads?.cefMarkerPresent ? (
                <>
                  {library?.downloads?.mode !== 'cef' && (
                    <button
                      type="button"
                      disabled={cefBusy}
                      onClick={async () => {
                        setCefBusy(true);
                        try {
                          await api.setSteamDirectControl(true, true);
                          toast(t('Steam redémarre discrètement en mode direct…'));
                        } catch (e) {
                          toast(actionErrorMessage(e));
                        } finally {
                          setCefBusy(false);
                        }
                      }}
                      className="h-9 cursor-pointer rounded-full bg-accent px-3.5 text-xs font-bold text-on-accent disabled:opacity-60"
                    >
                      {cefBusy ? t('Redémarrage…') : t('Connecter')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={cefBusy}
                    onClick={async () => {
                      setCefBusy(true);
                      try {
                        await api.setSteamDirectControl(false, false);
                        toast(t('Contrôle direct désactivé (effectif au prochain redémarrage de Steam)'));
                      } catch (e) {
                        toast(actionErrorMessage(e));
                      } finally {
                        setCefBusy(false);
                      }
                    }}
                    className={PILL(false)}
                  >
                    {t('Désactiver')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={cefBusy}
                  onClick={async () => {
                    setCefBusy(true);
                    try {
                      const res = await api.setSteamDirectControl(true, true);
                      toast(res.connected ? t('Contrôle direct de Steam activé') : t('Contrôle direct activé : Steam redémarre discrètement…'));
                    } catch (e) {
                      toast(actionErrorMessage(e));
                    } finally {
                      setCefBusy(false);
                    }
                  }}
                  className="h-9 cursor-pointer rounded-full bg-accent px-3.5 text-xs font-bold text-on-accent disabled:opacity-60"
                >
                  {cefBusy ? t('Activation…') : t('Activer et redémarrer Steam')}
                </button>
              )}
            </div>
          </div>
          {!isMac && (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-semibold text-text">{t('Mise à jour des jeux Epic')}</span>
              <span className="text-xs text-subtle">
                {t('« Par ArcadeX » télécharge la mise à jour avec Legendary (outil libre de Heroic), avec la progression dans ArcadeX, sans ouvrir le lanceur Epic ni lancer le jeu. Expérimental.')}
              </span>
            </div>
            <div role="radiogroup" aria-label={t('Mise à jour des jeux Epic')} className="flex flex-wrap gap-2">
              {([['launcher', t('Par le lanceur Epic')], ['steammm', t('Par ArcadeX (expérimental)')]] as const).map(([id, label]) => {
                const on = (systemPrefs.epicUpdateMode ?? 'steammm') === id;
                const disabled = id === 'steammm' && !systemPrefs.epicUpdaterAvailable;
                return (
                  <button key={id} type="button" role="radio" aria-checked={on} disabled={disabled} title={disabled ? t('Legendary est absent de cette installation') : undefined} onClick={() => changeSystem({ epicUpdateMode: id })} className={`${PILL(on)} disabled:cursor-not-allowed disabled:opacity-50`}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          )}
        </section>
      )}

      {isWelcome && appearanceSection}

      {!isWelcome && <SyncCard />}

      {/* N° 75 : dossier global de sauvegarde des parties */}
      {!isWelcome && systemPrefs && (
        <section aria-labelledby="saves-title" className="flex flex-col gap-4 rounded-[22px] border border-fg/[.08] bg-surface p-7">
          <div className="flex flex-col gap-1">
            <h2 id="saves-title" className="m-0 inline-flex items-center gap-2 font-display text-xl font-extrabold">
              <HardDriveDownload size={20} className="text-accent-ink" aria-hidden />
              {t('Sauvegarde des parties')}
            </h2>
            <p className="m-0 text-xs leading-relaxed text-subtle">
              {t('Choisis le dossier où ArcadeX range les copies horodatées de tes sauvegardes de jeu (disque externe, dossier cloud ou partage réseau de ton serveur maison).')}
            </p>
          </div>
          {systemPrefs.backupFolder && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-fg/[.04] px-4 py-3 text-sm">
              <span className="truncate font-mono text-xs font-semibold text-text" title={systemPrefs.backupFolder}>
                {systemPrefs.backupFolder}
              </span>
            </div>
          )}
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() =>
                void api
                  .chooseBackupFolder()
                  .then((next) => {
                    if (next) {
                      setSystemPrefs(next);
                      toast(t('Dossier de sauvegarde enregistré'));
                    }
                  })
                  .catch((err) => toast(errMsg(err)))
              }
              className={
                systemPrefs.backupFolder
                  ? 'ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-text'
                  : 'inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent'
              }
            >
              <FolderOpen size={16} aria-hidden />
              {systemPrefs.backupFolder ? t('Changer de dossier') : t('Choisir le dossier de backups')}
            </button>
            {systemPrefs.backupFolder && (
              <button
                type="button"
                onClick={() => changeSystem({ backupFolder: null })}
                className="ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-subtle hover:text-text"
              >
                {t('Retirer')}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Bottom section: Demo mode + Clear cache */}
      <section className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-base font-bold text-text">{t('Mode démo')}</span>
            <span className="text-xs text-subtle">
              {t('Affiche une bibliothèque d’exemple de 30 jeux sans utiliser tes comptes')}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-label={t('Mode démo')}
            aria-checked={Boolean(settings?.demo)}
            disabled={demoBusy}
            onClick={() => void handleToggleDemo(!settings?.demo)}
            className={`relative h-7 w-12 cursor-pointer rounded-full transition-colors ${
              settings?.demo ? 'bg-accent' : 'bg-fg/15'
            }`}
          >
            <span
              className={`block h-5 w-5 rounded-full bg-on-light transition-transform ${
                settings?.demo ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="h-px bg-fg/[.08]" />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-base font-bold text-text">{t('Cache de la bibliothèque')}</span>
            <span className="text-xs text-subtle">
              {t('Force le rechargement complet des métadonnées et des images. Tes favoris et collections personnelles sont conservés.')}
            </span>
          </div>

          {confirmClear ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleClearCache()}
                className="h-10 cursor-pointer rounded-full bg-red-500/90 px-4 text-sm font-bold text-on-danger hover:bg-red-500"
              >
                {t('Confirmer')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="ghost h-10 cursor-pointer rounded-full border border-fg/12 px-4 text-sm font-semibold text-text"
              >
                {t('Annuler')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/12 px-4 text-sm font-semibold text-text"
            >
              <Trash2 size={15} aria-hidden />
              {t('Vider le cache')}
            </button>
          )}
        </div>
      </section>

      {!isWelcome && (
        <section
          aria-label={t('Diagnostic et manette')}
          className="flex flex-col gap-5 rounded-[22px] border border-fg/[.08] bg-surface p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <h2 className="m-0 font-display text-xl font-extrabold">{t('Mode salon, diagnostic & manette')}</h2>
              <span className="text-xs text-subtle">
                {t('Teste ta manette PS5 / Xbox (boutons, sticks, vibrations, latence) ou consulte et copie tes rapports de diagnostic enregistrés au salon.')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTesterOpen(true)}
                className="ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/12 px-4 text-sm font-semibold text-text"
              >
                <Gamepad2 size={15} aria-hidden />
                {t('Tester la manette')}
              </button>
              <button
                type="button"
                onClick={() => setDiagOpen(true)}
                className="ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/12 px-4 text-sm font-semibold text-text"
              >
                <AlertTriangle size={15} aria-hidden />
                {diagRecording.recording ? t('Enregistrement en cours…') : t('Rapports de diagnostic')}
              </button>
            </div>
          </div>

          {systemPrefs?.supported && (
            <AppearanceSwitch
              label={t('Basculer automatiquement en Mode salon à la connexion Moonlight')}
              hint={t('Dès qu’une session Sunshine / Moonlight démarre depuis la télé, ArcadeX passe automatiquement en plein écran Mode salon.')}
              on={systemPrefs.autoSalonOnMoonlight !== false}
              onChange={(on) => changeSystem({ autoSalonOnMoonlight: on })}
            />
          )}

          {gameBarStatus?.supported && (
            <AppearanceSwitch
              label={t('Empêcher le bouton PS / Xbox d’ouvrir la Xbox Game Bar')}
              hint={t('Évite qu’un menu Windows bloque ta manette quand tu appuies sur le bouton central en jeu. (Dans Steam › Paramètres › Contrôleur, désactive aussi « Le bouton Guide active Steam ».)')}
              on={gameBarStatus.disabled}
              onChange={(disabled) => {
                void api
                  .setGameBarDisabled(disabled)
                  .then((next) => {
                    setGameBarStatus(next);
                    toast(
                      next.disabled
                        ? t('Xbox Game Bar désactivée sur le bouton PS / Xbox')
                        : t('Xbox Game Bar réactivée sur le bouton PS / Xbox'),
                    );
                  })
                  .catch((err) => toast(errMsg(err)));
              }}
            />
          )}
        </section>
      )}

      <section className="flex flex-col gap-4 rounded-[22px] border border-fg/[.08] bg-surface p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 font-display text-xl font-extrabold">{t('Application')}</h2>
            {appUpdate && <span className="text-xs text-subtle">{t('Version actuelle : {currentVersion}', { currentVersion: appUpdate.currentVersion })}</span>}
          </div>
          {appUpdate && appUpdate.status !== 'unsupported' && (
            <div className="flex flex-wrap items-center gap-2">
              {appUpdate.status === 'downloaded' && (
                <button
                  type="button"
                  onClick={() => void api.installAppUpdate().catch((e: unknown) => toast(errMsg(e)))}
                  className="h-10 cursor-pointer rounded-full bg-accent px-4 text-sm font-bold text-on-accent"
                >
                  {t('Redémarrer pour installer')}
                </button>
              )}
              <button
                type="button"
                disabled={appUpdate.status === 'checking' || appUpdate.status === 'downloading'}
                onClick={() => void handleCheckAppUpdate()}
                className="ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/12 px-4 text-sm font-semibold text-text disabled:opacity-60"
              >
                {t('Rechercher des mises à jour')}
              </button>
            </div>
          )}
        </div>
        {appUpdate && (
          <p
            role="status"
            className={`m-0 text-sm ${appUpdate.status === 'error' ? 'font-medium text-red-400' : 'text-soft'}`}
          >
            {appUpdateText(appUpdate)}
          </p>
        )}
      </section>
      {detailEditorOpen && <DetailLayoutEditor onClose={() => setDetailEditorOpen(false)} />}
      {testerOpen && <GamepadTesterModal onClose={() => setTesterOpen(false)} />}
      {diagOpen && (
        <DiagnosticModal
          onClose={() => setDiagOpen(false)}
          recordingState={diagRecording}
          onRecordingStateChange={setDiagRecording}
        />
      )}
    </div>
  );
}
