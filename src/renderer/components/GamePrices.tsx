import { useEffect, useState } from 'react';
import { ExternalLink, Pencil, TrendingDown } from 'lucide-react';
import { formatPrice } from '@shared/money';
import type { Dlc, Game } from '@shared/types';
import { api } from '../bridge';
import { useHistoricalLows, useToast } from '../hooks';
import { imageSrc } from '../image-src';
import { locale, t } from '@shared/i18n';

/** N° 66, 80 et 86 : prix actuel, prix réellement payé, plus bas historique (ITAD) et liste des DLC. */
export function GamePrices({ game, dlc }: { game: Game; dlc: Dlc[] | null | undefined }) {
  const toast = useToast();
  const price = game.meta?.price;
  const isSteam = game.platform === 'steam';
  const { data: lows } = useHistoricalLows(isSteam ? [game.platformId] : []);
  const low = isSteam ? lows?.[game.platformId] : undefined;
  const q = encodeURIComponent(game.title);
  const dlcs = dlc ?? [];
  const dlcTotal = dlcs.reduce((s, d) => s + (d.price && !d.price.free ? d.price.final : 0), 0);
  const currency = price?.currency ?? dlcs.find((d) => d.price)?.price?.currency ?? 'CAD';

  const [editingPaid, setEditingPaid] = useState(false);
  const [paidDraft, setPaidDraft] = useState('');
  const [dateDraft, setDateDraft] = useState('');

  useEffect(() => {
    setEditingPaid(false);
    setPaidDraft(game.paidPrice !== undefined ? (game.paidPrice / 100).toFixed(2).replace('.', ',') : '');
    setDateDraft(game.purchasedAt ?? '');
  }, [game.id, game.paidPrice, game.purchasedAt]);

  const savePaid = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = paidDraft.trim().replace(',', '.');
    let cents: number | null = null;
    if (raw !== '') {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        toast(t('Indique un prix valide (ex. 14,99 ou 0).'));
        return;
      }
      cents = Math.round(n * 100);
    }
    const dt = dateDraft.trim() || null;
    try {
      await api.setGamePurchase(game.id, cents === null && dt === null ? null : { paidPrice: cents, purchasedAt: dt });
      setEditingPaid(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const clearPaid = async () => {
    try {
      await api.setGamePurchase(game.id, null);
      setEditingPaid(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <aside aria-label={t('Prix et DLC')} className="flex flex-col gap-4 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
      <h2 className="m-0 font-display text-2xl font-extrabold">{t('Prix et DLC')}</h2>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-subtle">{t('Prix actuel')}</span>
        <span className="flex items-center gap-2">
          {price && price.discount > 0 && (
            <>
              <span className="rounded-md bg-recent/15 px-1.5 py-0.5 text-xs font-bold text-recent">−{price.discount} %</span>
              <span className="text-xs text-muted line-through">{formatPrice({ ...price, final: price.initial })}</span>
            </>
          )}
          <span className="font-display text-xl font-extrabold tabular-nums text-text">
            {price === undefined ? (isSteam ? '…' : '—') : price === null ? t('Plus en vente') : formatPrice(price)}
          </span>
        </span>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-fg/[.08] bg-surface-2/40 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-subtle">{t('Prix réellement payé')}</span>
          {!editingPaid && (
            <button
              type="button"
              onClick={() => setEditingPaid(true)}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-accent-ink hover:underline"
            >
              <Pencil size={11} aria-hidden />
              {game.paidPrice !== undefined || game.purchasedAt ? t('Modifier') : t('Renseigner')}
            </button>
          )}
        </div>
        {!editingPaid ? (
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-semibold tabular-nums text-text">
              {game.paidPrice !== undefined
                ? formatPrice({ currency, initial: game.paidPrice, final: game.paidPrice, discount: 0, free: game.paidPrice === 0 })
                : t('Non renseigné')}
            </span>
            {game.purchasedAt && (
              <span className="text-xs text-subtle">
                {t('Acheté le')}{' '} {new Date(`${game.purchasedAt}T12:00:00Z`).toLocaleDateString(locale())}
              </span>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void savePaid(e)} className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px] text-subtle">
                {t('Montant ({currency})', { currency })}
                <input
                  aria-label={t('Prix payé')}
                  value={paidDraft}
                  onChange={(e) => setPaidDraft(e.target.value)}
                  placeholder={t('Ex. 14,99 ou 0')}
                  className="h-8 rounded-lg border border-fg/15 bg-bg px-2.5 text-xs text-text outline-none focus:border-accent"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-subtle">
                {t("Date d'achat")}
                <input
                  type="date"
                  aria-label={t("Date d'achat")}
                  value={dateDraft}
                  onChange={(e) => setDateDraft(e.target.value)}
                  className="h-8 rounded-lg border border-fg/15 bg-bg px-2 text-xs text-text outline-none focus:border-accent"
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button type="submit" className="h-7 cursor-pointer rounded-full bg-accent px-3 text-xs font-bold text-on-accent">
                  {t('Enregistrer')}
                </button>
                <button type="button" onClick={() => setEditingPaid(false)} className="cursor-pointer text-xs text-subtle hover:text-text">
                  {t('Annuler')}
                </button>
              </div>
              {(game.paidPrice !== undefined || game.purchasedAt) && (
                <button type="button" onClick={() => void clearPaid()} className="cursor-pointer text-xs text-subtle hover:text-text">
                  {t('Effacer')}
                </button>
              )}
            </div>
          </form>
        )}
      </div>

      {low && !low.estimated && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-fg/[.08] bg-surface-2/60 px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-subtle">
            <TrendingDown size={13} className="text-recent" aria-hidden />
            {t('Plus bas historique :')}{' '}
            <strong className="font-semibold text-text">
              {formatPrice({ currency: low.currency, initial: low.amount, final: low.amount, discount: low.cut, ...(low.estimated ? { estimated: true } : {}) })}
            </strong>
            {low.cut > 0 ? ` (−${low.cut} %)` : ''}
          </span>
          {low.isCurrentLow && (
            <span className="rounded-full border border-recent/35 bg-recent/15 px-2 py-0.5 text-[11px] font-bold text-recent">
              {t('Plus bas historique')}
            </span>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {isSteam && (
          <a href={`https://steamdb.info/app/${game.platformId}/`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-steam hover:underline">
            {t('Historique des prix (SteamDB)')}{' '} <ExternalLink size={11} aria-hidden />
          </a>
        )}
        <a href={`https://isthereanydeal.com/search/?q=${q}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-steam hover:underline">
          {t('Meilleur prix (IsThereAnyDeal)')}{' '} <ExternalLink size={11} aria-hidden />
        </a>
      </div>

      {isSteam && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted">DLC ({dlcs.length})</span>
            {dlcTotal > 0 && <span className="text-xs text-subtle">{t('Total :')}{' '} {formatPrice({ currency, initial: dlcTotal, final: dlcTotal, discount: 0 })}</span>}
          </div>
          {dlc === undefined ? (
            <p className="m-0 text-sm text-subtle">{t('Chargement…')}</p>
          ) : dlcs.length === 0 ? (
            <p className="m-0 text-sm text-subtle">{t('Aucun DLC pour ce jeu.')}</p>
          ) : (
            <ul className="m-0 flex max-h-[320px] list-none flex-col gap-1.5 overflow-y-auto p-0 pr-1">
              {dlcs.map((d) => (
                <li key={d.id}>
                  <a href={`https://store.steampowered.com/app/${d.id}/`} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-[12px] px-1.5 py-1.5 hover:bg-fg/[.04]">
                    {d.image ? (
                      <img src={imageSrc(d.image)} alt="" loading="lazy" className="h-[34px] w-[72px] shrink-0 rounded-md object-cover" />
                    ) : (
                      <span className="h-[34px] w-[72px] shrink-0 rounded-md bg-surface-2" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm text-text">{d.name}</span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-soft">{formatPrice(d.price)}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </aside>
  );
}
