/**
 * Références fixes des écritures Blnk : rejouer une étape donne une erreur de
 * doublon (409), jamais une seconde écriture.
 */
export const ledgerRefs = {
  limitGrant: (cycleId: string, code: string) => `limit:${cycleId}:${code}`,
  limitAdjust: (cycleId: string, code: string, n: number) =>
    `limit-adj:${cycleId}:${code}:${n}`,
  limitRelease: (cycleId: string, code: string) =>
    `limit-release:${cycleId}:${code}`,
  settle: (cycleId: string, code: string) => `settle:${cycleId}:${code}`,
  settlementAccount: (cycleId: string) => `@settlement-${cycleId}`,
  LIMITS_ACCOUNT: '@limits',
};
