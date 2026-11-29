import { ExternalLink, TrendingDown } from 'lucide-react';
import { formatPrice } from '@shared/money';
import type { Dlc, Game } from '@shared/types';
import { useHistoricalLows } from '../hooks';
import { imageSrc } from '../image-src';

/** N° 66 et 86 : prix actuel du jeu (avec réduction), plus bas historique (ITAD) et liste des DLC. */
export function GamePrices({ game, dlc }: { game: Game; dlc: Dlc[] | null | undefined }) {
  const price = game.meta?.price;
  const isSteam = game.platform === 'steam';
  const { data: lows } = useHistoricalLows(isSteam ? [game.platformId] : []);
  const low = isSteam ? lows?.[game.platformId] : undefined;
  const q = encodeURIComponent(game.title);
  const dlcs = dlc ?? [];
  const dlcTotal = dlcs.reduce((s, d) => s + (d.price && !d.price.free ? d.price.final : 0), 0);
  const currency = dlcs.find((d) => d.price)?.price?.currency ?? 'EUR';

  return (
    <aside aria-label="Prix et DLC" className="flex flex-col gap-4 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
      <h2 className="m-0 font-display text-2xl font-extrabold">Prix et DLC</h2>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-subtle">Prix actuel</span>
        <span className="flex items-center gap-2">
          {price && price.discount > 0 && (
            <>
              <span className="rounded-md bg-recent/15 px-1.5 py-0.5 text-xs font-bold text-recent">−{price.discount} %</span>
              <span className="text-xs text-muted line-through">{formatPrice({ ...price, final: price.initial })}</span>
            </>
          )}
          <span className="font-display text-xl font-extrabold tabular-nums text-text">
            {price === undefined ? (isSteam ? '…' : '—') : price === null ? 'Plus en vente' : formatPrice(price)}
          </span>
        </span>
      </div>
      {low && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-fg/[.08] bg-surface-2/60 px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-subtle">
            <TrendingDown size={13} className="text-recent" aria-hidden />
            Plus bas historique :{' '}
            <strong className="font-semibold text-text">
              {formatPrice({ currency: low.currency, initial: low.amount, final: low.amount, discount: low.cut })}
            </strong>
            {low.cut > 0 ? ` (−${low.cut} %)` : ''}
          </span>
          {low.isCurrentLow && (
            <span className="rounded-full border border-recent/35 bg-recent/15 px-2 py-0.5 text-[11px] font-bold text-recent">
              Plus bas historique
            </span>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {isSteam && (
          <a href={`https://steamdb.info/app/${game.platformId}/`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-steam hover:underline">
            Historique des prix (SteamDB) <ExternalLink size={11} aria-hidden />
          </a>
        )}
        <a href={`https://isthereanydeal.com/search/?q=${q}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-steam hover:underline">
          Meilleur prix (IsThereAnyDeal) <ExternalLink size={11} aria-hidden />
        </a>
      </div>

      {isSteam && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted">DLC ({dlcs.length})</span>
            {dlcTotal > 0 && <span className="text-xs text-subtle">Total : {formatPrice({ currency, initial: dlcTotal, final: dlcTotal, discount: 0 })}</span>}
          </div>
          {dlc === undefined ? (
            <p className="m-0 text-sm text-subtle">Chargement…</p>
          ) : dlcs.length === 0 ? (
            <p className="m-0 text-sm text-subtle">Aucun DLC pour ce jeu.</p>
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
