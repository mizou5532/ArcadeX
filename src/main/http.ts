export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}

/** Origin + path only: query strings may hold API keys. */
function safeUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch {
    return url.split('?')[0];
  }
}

export async function fetchJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const { timeoutMs = 15000, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...rest, signal: controller.signal });
    } catch (e) {
      const reason = controller.signal.aborted ? 'timeout' : e instanceof Error ? e.name : 'error';
      throw new HttpError(0, `Network error (${reason}) for ${safeUrl(url)}`);
    }
    if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status} for ${safeUrl(url)}`);
    try {
      return (await res.json()) as T;
    } catch {
      throw new HttpError(0, `Invalid JSON from ${safeUrl(url)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchText(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<string> {
  const { timeoutMs = 15000, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...rest, signal: controller.signal });
    } catch (e) {
      const reason = controller.signal.aborted ? 'timeout' : e instanceof Error ? e.name : 'error';
      throw new HttpError(0, `Network error (${reason}) for ${safeUrl(url)}`);
    }
    if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status} for ${safeUrl(url)}`);
    try {
      return await res.text();
    } catch (e) {
      const reason = controller.signal.aborted ? 'timeout' : e instanceof Error ? e.name : 'error';
      throw new HttpError(0, `Network error (${reason}) for ${safeUrl(url)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Serialises calls and starts them at least `minIntervalMs` apart.
 *
 * `burst` réserve quelques appels « urgents » (ex. la fiche Boutique que la personne vient d'ouvrir) qui passent
 * devant la file de fond (enrichissement de la bibliothèque) au lieu d'attendre derrière elle. Chaque appel urgent
 * repousse la file de fond d'un intervalle : le débit total envoyé au service ne dépasse pas la limite + `burst`.
 * Les jetons urgents se rechargent à raison d'un par `minIntervalMs × 4`.
 */
export class RateLimiter {
  private last = 0;
  private chain: Promise<unknown> = Promise.resolve();
  private tokens: number;
  private refilledAt = Date.now();
  constructor(
    private minIntervalMs: number,
    private burst = 0,
  ) {
    this.tokens = burst;
  }

  private takeUrgentToken(): boolean {
    if (this.burst <= 0) return false;
    const now = Date.now();
    const period = Math.max(1, this.minIntervalMs * 4);
    const gained = Math.floor((now - this.refilledAt) / period);
    if (gained > 0) {
      this.tokens = Math.min(this.burst, this.tokens + gained);
      this.refilledAt += gained * period;
    }
    if (this.tokens >= this.burst) this.refilledAt = now;
    if (this.tokens <= 0) return false;
    this.tokens -= 1;
    // La file de fond rend la place prise : le débit moyen reste le même.
    this.last = Math.max(this.last + this.minIntervalMs, now);
    return true;
  }

  schedule<T>(fn: () => Promise<T>, opts: { urgent?: boolean } = {}): Promise<T> {
    if (opts.urgent && this.takeUrgentToken()) return Promise.resolve().then(fn);
    const run = async () => {
      const wait = this.last + this.minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.last = Date.now();
      return fn();
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }
}
