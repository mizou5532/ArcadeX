import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ImageUp, Loader2, RotateCcw, Search, X } from 'lucide-react';
import type { ArtCandidate, ArtKind, ArtSearchResult, Game } from '@shared/types';
import { api } from '../bridge';
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGE_BYTES, onOpenArtEditor, readFileAsDataUrl } from '../art-editor';
import { useToast } from '../hooks';
import { imageSrc } from '../image-src';
import { CoverArt, titleGradient } from './ArtImage';
import { t } from '@shared/i18n';

/** N° 35 : choisir une autre jaquette, bannière ou logo (fichier du PC ou SteamGridDB). */

const KINDS: { kind: ArtKind; label: string; aspect: string }[] = [
  { kind: 'cover', get label() { return t('Jaquette'); }, aspect: 'aspect-[2/3]' },
  { kind: 'hero', get label() { return t('Bannière'); }, aspect: 'aspect-[96/31]' },
  { kind: 'logo', get label() { return t('Logo'); }, aspect: 'aspect-[16/9]' },
];

const SEARCH_ERRORS: Record<NonNullable<ArtSearchResult['error']>, string> = {
  get 'no-key'() { return t('Ajoute une clé SteamGridDB dans les Réglages pour parcourir le catalogue communautaire.'); },
  get 'bad-key'() { return t('Clé SteamGridDB refusée : vérifie-la dans les Réglages.'); },
  get 'not-found'() { return t('Aucune image trouvée sur SteamGridDB pour ce jeu.'); },
  get network() { return t('Impossible de joindre SteamGridDB. Réessaie plus tard.'); },
};

export function CustomArtModal({ game, onClose }: { game: Game; onClose: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [kind, setKind] = useState<ArtKind>('cover');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState<{ kind: ArtKind; loading: boolean; result?: ArtSearchResult } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const info = KINDS.find((k) => k.kind === kind)!;
  const custom = game.customArt?.includes(kind) ?? false;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async (p: Promise<void>, done: string) => {
    setBusy(true);
    try {
      await p;
      toast(done);
    } catch (e) {
      toast(e instanceof Error && e.message === 'bad-image' ? t('Image refusée : choisis un PNG, JPEG, WebP ou GIF.') : t("L'action a échoué. Réessaie."));
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
      toast(t('Image refusée : choisis un PNG, JPEG, WebP ou GIF de 15 Mo maximum.'));
      return;
    }
    await run(readFileAsDataUrl(file).then((url) => api.uploadCustomArt(game.id, kind, url)), t('Image enregistrée'));
  };

  const doSearch = async () => {
    setSearch({ kind, loading: true });
    const k = kind;
    try {
      const result = await api.searchCustomArt(game.id, k);
      setSearch((s) => (s && s.kind === k ? { kind: k, loading: false, result } : s));
    } catch {
      setSearch((s) => (s && s.kind === k ? { kind: k, loading: false, result: { candidates: [], error: 'network' } } : s));
    }
  };

  const pick = (c: ArtCandidate) => void run(api.setCustomArt(game.id, kind, c.url), t('Image enregistrée'));
  const shown = search && search.kind === kind ? search : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Images de {title}', { title: game.title })}
        className="flex max-h-[88vh] w-full max-w-3xl flex-col gap-5 overflow-hidden rounded-[22px] border border-fg/10 bg-popover/96 p-6 shadow-[0_30px_80px_rgba(0,0,0,.6)]"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="m-0 font-display text-xl font-extrabold">{t('Personnaliser les images')}</h2>
            <p className="m-0 truncate text-xs text-subtle">{game.title}</p>
          </div>
          <button type="button" aria-label={t('Fermer')} onClick={onClose} className="ghost flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border text-text">
            <X size={18} />
          </button>
        </div>

        <div role="tablist" aria-label={t("Type d'image")} className="flex gap-2">
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              role="tab"
              aria-selected={k.kind === kind}
              onClick={() => setKind(k.kind)}
              className={`h-9 cursor-pointer rounded-full px-4 text-sm font-semibold transition-colors ${
                k.kind === kind ? 'bg-accent text-on-accent' : 'bg-fg/[.06] text-soft hover:bg-fg/10'
              }`}
            >
              {k.label}
              {game.customArt?.includes(k.kind) && <span className="ml-1.5 text-[10px] font-bold uppercase opacity-80">{t('· perso')}</span>}
            </button>
          ))}
        </div>

        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto pr-1 md:flex-row">
          <div className="flex shrink-0 flex-col gap-3 md:w-56">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('Actuelle')}</span>
            <Preview game={game} kind={kind} aspect={info.aspect} />
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPTED_IMAGE_TYPES.join(',')}
              className="hidden"
              data-testid="art-file"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-accent px-4 text-sm font-bold text-on-accent disabled:opacity-60"
            >
              <ImageUp size={16} aria-hidden />
              {t('Choisir un fichier…')}
            </button>
            {custom && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(api.setCustomArt(game.id, kind, null), t("Image d'origine rétablie"))}
                className="ghost inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-text disabled:opacity-60"
              >
                <RotateCcw size={15} aria-hidden />
                {t("Rétablir l'original")}
              </button>
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('Catalogue SteamGridDB')}</span>
              <button
                type="button"
                onClick={() => void doSearch()}
                disabled={shown?.loading}
                className="ghost inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-text disabled:opacity-60"
              >
                {shown?.loading ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Search size={15} aria-hidden />}
                {shown?.result ? t('Relancer') : t('Chercher')}
              </button>
            </div>
            {!shown && <p className="m-0 text-sm text-subtle">{t('Parcours les images proposées par la communauté pour ce jeu.')}</p>}
            {shown?.result?.error && (
              <p role="status" className="m-0 text-sm text-soft">
                {SEARCH_ERRORS[shown.result.error]}{' '}
                {(shown.result.error === 'no-key' || shown.result.error === 'bad-key') && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate('/settings');
                    }}
                    className="cursor-pointer font-semibold text-accent-ink hover:underline"
                  >
                    {t('Ouvrir les Réglages')}
                  </button>
                )}
              </p>
            )}
            {shown?.result && shown.result.candidates.length > 0 && (
              <ul className={`m-0 grid list-none gap-3 p-0 ${kind === 'cover' ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-2'}`}>
                {shown.result.candidates.map((c) => (
                  <li key={c.url}>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={c.width && c.height ? t('Utiliser cette image ({width}×{height})', { width: c.width, height: c.height }) : t('Utiliser cette image')}
                      aria-pressed={game.art[kind] === c.url}
                      onClick={() => pick(c)}
                      className={`block w-full cursor-pointer overflow-hidden rounded-[12px] border-2 bg-surface-2 transition-colors ${
                        game.art[kind] === c.url ? 'border-accent' : 'border-transparent hover:border-fg/30'
                      } ${info.aspect}`}
                    >
                      <img src={imageSrc(c.thumb)} alt="" loading="lazy" className={`h-full w-full ${kind === 'logo' ? 'object-contain p-2' : 'object-cover'}`} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Preview({ game, kind, aspect }: { game: Game; kind: ArtKind; aspect: string }) {
  const frame = `relative w-full overflow-hidden rounded-[14px] border border-fg/10 ${aspect}`;
  if (kind === 'cover') {
    return (
      <div className={frame} data-testid="art-preview">
        <CoverArt game={game} />
      </div>
    );
  }
  const url = game.art[kind] ?? (kind === 'hero' ? game.art.header : undefined);
  return (
    <div className={frame} data-testid="art-preview" style={{ background: titleGradient(game.title) }}>
      {url ? (
        <img src={imageSrc(url)} alt="" className={`h-full w-full ${kind === 'logo' ? 'object-contain p-3' : 'object-cover'}`} />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center p-3 text-center text-xs text-on-art">{t('Aucune image')}</span>
      )}
    </div>
  );
}

/** Monté une fois dans Shell : ouvre la fenêtre pour le jeu demandé par `openArtEditor`. */
export function CustomArtHost({ games }: { games: Game[] | undefined }) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => onOpenArtEditor(setId), []);
  const game = id ? games?.find((g) => g.id === id) : undefined;
  if (!game) return null;
  return <CustomArtModal game={game} onClose={() => setId(null)} />;
}
