/** What the main window does with a navigation the renderer started (link click, location change). */
export type NavigationDecision = 'allow' | 'external' | 'block';

/** Only https pages may be handed to the user's browser. */
export function isExternalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname !== '';
  } catch {
    return false;
  }
}

const withoutHash = (url: string): string | null => {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
};

/**
 * The app window only ever shows its own page (dev server URL or the packaged file:// index):
 * reloading it is allowed, https links open in the browser, anything else is blocked — otherwise
 * a plain <a href> would replace the app in its frameless window and get the preload bridge.
 */
export function decideNavigation(current: string, target: string): NavigationDecision {
  const page = withoutHash(current);
  if (page !== null && page === withoutHash(target)) return 'allow';
  return isExternalUrl(target) ? 'external' : 'block';
}
