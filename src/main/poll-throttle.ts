/**
 * m-4 : allonge la cadence des sondages en arrière-plan (processus PowerShell sous Windows,
 * lecture des manifestes, pont CEF) quand la fenêtre est cachée ou réduite et qu'aucune partie ni
 * mise à jour n'est active.
 */
export function shouldPollNow(opts: {
  now: number;
  lastAt: number;
  windowVisible: boolean;
  activeWork: boolean;
  visibleIntervalMs: number;
  hiddenIntervalMs: number;
}): boolean {
  const interval = opts.windowVisible || opts.activeWork ? opts.visibleIntervalMs : opts.hiddenIntervalMs;
  return opts.now - opts.lastAt >= interval;
}
