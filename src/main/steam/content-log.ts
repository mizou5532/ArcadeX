import { open, stat } from 'node:fs/promises';
import type { UpdatePhase } from '@shared/types';

/**
 * Lecture du journal de téléchargement de Steam (`<Steam>/logs/content_log.txt`).
 *
 * Les manifestes ACF ne sont pas réécrits pendant un téléchargement : seul ce journal dit en direct
 * ce que fait Steam (début, étape, débit, fin). Exemples de lignes réelles :
 *   [2026-11-28 20:04:03] AppID 2767030 update started : download 0/7808203632, store 0/0, reuse 0/873616935, delta 0/282906317, stage 0/9218422494
 *   [2026-11-28 20:04:03] AppID 2767030 App update changed : Running Update,Downloading,Staging,
 *   [2026-11-28 20:04:15] Current download rate: 871.335 Mbps
 *   [2026-11-28 20:05:35] AppID 2767030 finished update, 2 mounted depots (BuildID 26942945) : …
 *   [2026-11-28 20:05:35] AppID 2767030 scheduler finished : removed from schedule (result No Error, state 0xc)
 *   [2026-11-28 20:01:12] AppID 440 scheduler finished : staying in schedule (result Suspended, state 0xe)
 */
export type ContentLogEvent =
  | { kind: 'started'; appId: string; download: number; stage: number }
  | { kind: 'phase'; appId: string; phase: UpdatePhase }
  | { kind: 'rate'; bytesPerSecond: number }
  | { kind: 'finished'; appId: string }
  | { kind: 'suspended'; appId: string }
  /** Steam s'occupe du jeu (file, mise à jour lancée) sans étape précise. */
  | { kind: 'activity'; appId: string };

const total = (s: string): number => Number(s.split('/')[1] ?? 0) || 0;

/** Étape Steam d'après la liste « Running Update,Downloading,Staging, » (la plus avancée gagne). */
function phaseOf(flags: string): UpdatePhase | null {
  if (/Committing/.test(flags)) return 'finishing';
  if (/Downloading/.test(flags)) return 'downloading';
  if (/Staging/.test(flags)) return 'installing';
  if (/Verifying|Validating/.test(flags)) return 'verifying';
  if (/Preallocating|Reconfiguring/.test(flags)) return 'preallocating';
  return null;
}

export function parseContentLogLine(line: string): ContentLogEvent | null {
  let m = /AppID (\d+) update started : download (\d+\/\d+),.*?stage (\d+\/\d+)/.exec(line);
  if (m) return { kind: 'started', appId: m[1], download: total(m[2]), stage: total(m[3]) };
  m = /AppID (\d+) App update changed : (.*)$/.exec(line);
  if (m) {
    const phase = phaseOf(m[2]);
    return phase ? { kind: 'phase', appId: m[1], phase } : null;
  }
  m = /Start validating appID (\d+)/i.exec(line);
  if (m) return { kind: 'phase', appId: m[1], phase: 'verifying' };
  m = /Current download rate: ([\d.]+) Mbps/.exec(line);
  if (m) return { kind: 'rate', bytesPerSecond: Math.round((Number(m[1]) * 1_000_000) / 8) };
  m = /AppID (\d+) finished update/.exec(line);
  if (m) return { kind: 'finished', appId: m[1] };
  m = /AppID (\d+) scheduler finished : removed from schedule \(result No Error/.exec(line);
  if (m) return { kind: 'finished', appId: m[1] };
  m = /AppID (\d+) scheduler finished : staying in schedule \(result Suspended/.exec(line);
  if (m) return { kind: 'suspended', appId: m[1] };
  m = /AppID (\d+) (?:state changed : .*Update (?:Queued|Running|Started)|scheduler update|update prefetch)/.exec(line);
  if (m) return { kind: 'activity', appId: m[1] };
  return null;
}

/** Lit seulement les lignes ajoutées au journal depuis la lecture précédente. */
export class ContentLogTail {
  private offset: number | null = null;
  private rest = '';
  private skipPartial = false;

  /**
   * @param backlogBytes au premier appel, rend aussi les dernières lignes de l'historique (au plus
   * ce nombre d'octets) : utile pour connaître une mise à jour commencée avant le lancement de Steammm.
   */
  constructor(
    private readonly file: string,
    private readonly backlogBytes = 0,
  ) {}

  /** Première lecture : se place à la fin (l'historique ne compte pas, sauf `backlogBytes`). */
  async read(): Promise<string[]> {
    let size: number;
    try {
      size = (await stat(this.file)).size;
    } catch {
      return [];
    }
    if (this.offset === null || size < this.offset) {
      // Premier appel, ou journal recréé par Steam (taille plus petite) : on repart de la fin / du début.
      const first = this.offset === null;
      this.offset = first ? Math.max(0, size - this.backlogBytes) : 0;
      // Lecture au milieu du fichier : la première ligne est coupée, on l'ignore.
      this.skipPartial = first && this.backlogBytes > 0 && this.offset > 0;
      this.rest = '';
      if (this.offset === size) return [];
    }
    if (size === this.offset) return [];
    const fh = await open(this.file, 'r');
    try {
      const len = Math.min(size - this.offset, 4 * 1024 * 1024);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, this.offset);
      this.offset += len;
      const text = this.rest + buf.toString('utf8');
      const lines = text.split(/\r?\n/);
      this.rest = lines.pop() ?? '';
      if (this.skipPartial) {
        this.skipPartial = false;
        lines.shift();
      }
      return lines.filter((l) => l.trim());
    } finally {
      await fh.close();
    }
  }
}
