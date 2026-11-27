import { ValueTransformer } from 'typeorm';

/**
 * Le driver pg renvoie les colonnes `bigint` sous forme de texte : on les
 * convertit en bigint.
 */
export const bigintTransformer: ValueTransformer = {
  to: (value: bigint | null | undefined) =>
    value === null || value === undefined ? value : value.toString(),
  from: (value: string | null) => (value === null ? null : BigInt(value)),
};
