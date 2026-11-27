export type FlagName =
  'payment-type.merchant' | 'participant.onboarding' | 'settlement.usdc';

export interface FeatureFlags {
  isEnabled(flag: FlagName, ctx: { participantCode: string }): boolean;
}

export const FEATURE_FLAGS = Symbol('FEATURE_FLAGS');
