import { platformColor, platformName } from '@shared/platforms';
import { t } from '@shared/i18n';
import { useXboxLogin, useXboxLogout, useXboxStatus } from '../hooks';
import { PlatformIcon } from './PlatformBadge';

const BTN = 'ghost inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-text disabled:opacity-60';
const PRIMARY = 'inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent disabled:opacity-60';

/** « Mis à jour il y a 5 min » ; vide sans date. */
export function updatedAgo(iso: string | null | undefined, now: Date = new Date()): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at)) return '';
  const min = Math.max(0, Math.floor((now.getTime() - at) / 60_000));
  if (min < 1) return t('Mis à jour à l’instant');
  if (min < 60) return t('Mis à jour il y a {min} min', { min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('Mis à jour il y a {h} h', { h });
  return t('Mis à jour il y a {d} j', { d: Math.floor(h / 24) });
}

function Row({ platform, title, children, action }: { platform: 'xbox'; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex items-center gap-3.5 py-3">
      <span style={{ color: platformColor(platform) }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fg/[.06]">
        <PlatformIcon platform={platform} size={18} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold text-text">{title}</span>
        {children}
      </div>
      {action}
    </div>
  );
}

const Line = ({ children, error = false }: { children: React.ReactNode; error?: boolean }) => (
  <span className={`text-xs ${error ? 'font-medium text-red-400' : 'text-subtle'}`}>{children}</span>
);

function XboxRow() {
  const { data: s } = useXboxStatus();
  const login = useXboxLogin();
  const logout = useXboxLogout();
  const name = platformName('xbox');
  if (!s) return <Row platform="xbox" title={name}><Line>…</Line></Row>;
  const signIn = (
    <button type="button" disabled={login.isPending} onClick={() => login.mutate()} className={PRIMARY}>
      {login.isPending ? t('Connexion…') : t('Se connecter à Xbox')}
    </button>
  );
  switch (s.state) {
    case 'unavailable':
      return <Row platform="xbox" title={name}><Line>{t('Connexion Xbox pas encore activée dans cette version')}</Line></Row>;
    case 'signed-out':
      return (
        <Row platform="xbox" title={name} action={signIn}>
          <Line>{t('Connecte ton compte Microsoft : tous tes jeux Xbox, tes heures, ton Gamerscore et tes amis.')}</Line>
        </Row>
      );
    case 'expired':
      return <Row platform="xbox" title={name} action={signIn}><Line error>{t('Reconnecte-toi à Xbox.')}</Line></Row>;
    default:
      return (
        <Row
          platform="xbox"
          title={name}
          action={
            <button type="button" disabled={logout.isPending} onClick={() => logout.mutate()} className={BTN}>
              {t('Se déconnecter')}
            </button>
          }
        >
          <Line>{t('Connecté en tant que {gamertag}', { gamertag: s.gamertag || '—' })}</Line>
          {s.error ? <Line error>{s.error}</Line> : s.updatedAt ? <Line>{updatedAgo(s.updatedAt)}</Line> : null}
        </Row>
      );
  }
}

/**
 * Réglages › Compte Xbox (spec 2026-12-07-connexion-xbox-riot) : connexion au compte Microsoft dans la
 * fenêtre officielle ; ArcadeX ne voit jamais le mot de passe.
 */
export function PlatformAccountsCard() {
  return (
    <section aria-labelledby="accounts-title" className="flex flex-col gap-2 rounded-[22px] border border-fg/[.08] bg-surface p-7">
      <div className="flex flex-col gap-1">
        <h2 id="accounts-title" className="m-0 font-display text-xl font-extrabold">
          {t('Compte Xbox')}
        </h2>
        <p className="m-0 text-xs leading-relaxed text-subtle">
          {t('Tes heures, tes jeux et ce que font tes amis. Rien n’est publié : ArcadeX lit seulement.')}
        </p>
      </div>
      <div className="flex flex-col divide-y divide-fg/[.06]">
        <XboxRow />
      </div>
    </section>
  );
}
