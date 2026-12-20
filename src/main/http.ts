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

/** Serialises calls and starts them at least `minIntervalMs` apart. */
export class RateLimiter {
  private last = 0;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private minIntervalMs: number) {}

  schedule<T>(fn: () => Promise<T>): Promise<T> {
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
