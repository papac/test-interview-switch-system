import { FeatureFlags, FlagName } from '@vendor/domain/ports';

/**
 * Feature flags lus dans la configuration (`flag=p1,p2;flag2=p3`). Utilisé
 * quand Unleash n'est pas configuré.
 */
export class StaticFlagsAdapter implements FeatureFlags {
  private readonly enabled = new Map<string, Set<string>>();

  constructor(spec: string | undefined) {
    for (const part of (spec ?? '').split(';').filter(Boolean)) {
      const [flag, participants = ''] = part.split('=');
      this.enabled.set(
        flag!.trim(),
        new Set(
          participants
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean),
        ),
      );
    }
  }

  isEnabled(flag: FlagName, ctx: { participantCode: string }): boolean {
    return this.enabled.get(flag)?.has(ctx.participantCode) ?? false;
  }
}
