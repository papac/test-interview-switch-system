const BASE_MS = 1_000;
const MAX_DELAY_MS = 3_600_000;
const GIVE_UP_AFTER_MS = 24 * 3_600_000;

/**
 * Délai avant le prochain essai d'envoi : il double à chaque fois (1 s, 2 s, 4
 * s…) sans dépasser 1 h. Renvoie `null` quand l'événement échoue depuis plus de
 * 24 h : il passe DEAD et un opérateur peut le relancer.
 */
export function nextAttemptDelay(
  attempts: number,
  firstCreatedAt: Date,
  now: Date,
): number | null {
  if (now.getTime() - firstCreatedAt.getTime() > GIVE_UP_AFTER_MS) return null;
  if (attempts >= 22) return MAX_DELAY_MS;
  return Math.min(BASE_MS * 2 ** attempts, MAX_DELAY_MS);
}
