import { ValueTransformer } from 'typeorm';

/** Les colonnes `bigint` reviennent du driver pg sous forme de chaîne : on les expose en bigint. */
export const bigintTransformer: ValueTransformer = {
  to: (value: bigint | null | undefined) =>
    value === null || value === undefined ? value : value.toString(),
  from: (value: string | null) => (value === null ? null : BigInt(value)),
};
