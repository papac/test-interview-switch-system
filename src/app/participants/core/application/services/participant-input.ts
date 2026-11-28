import { DomainError } from '@vendor/domain';
import { ParticipantType } from '../../domain/entities/participant.entity';

/** Règles de saisie communes à l'inscription et à la modification. */
const CODE = /^[a-z0-9][a-z0-9-]{2,39}$/;
/** Mots déjà pris par des routes (/v1/admin/participants/positions). */
const RESERVED_CODES = ['positions'];
const TYPES: ParticipantType[] = ['FINTECH', 'MMO', 'BANK'];

const invalid = (field: string, rule: string) =>
  new DomainError('VALIDATION_FAILED', `${field}: ${rule}`);

export function checkCode(code: unknown): string {
  if (
    typeof code !== 'string' ||
    !CODE.test(code) ||
    RESERVED_CODES.includes(code)
  )
    throw invalid(
      'code',
      '3 à 40 caractères parmi a-z, 0-9 et « - », sans tiret au début',
    );
  return code;
}

export function checkName(name: unknown): string {
  if (typeof name !== 'string' || !name.trim() || name.length > 120)
    throw invalid('name', 'texte non vide de 120 caractères au plus');
  return name.trim();
}

export function checkType(type: unknown): ParticipantType {
  if (!TYPES.includes(type as ParticipantType))
    throw invalid('type', TYPES.join(', '));
  return type as ParticipantType;
}

export function checkUrl(field: string, value: unknown): string {
  let url: URL | undefined;
  try {
    url = typeof value === 'string' ? new URL(value) : undefined;
  } catch {
    url = undefined;
  }
  if (!url || !['http:', 'https:'].includes(url.protocol))
    throw invalid(field, 'URL http ou https');
  return value as string;
}

export function checkLimit(limit: unknown): bigint {
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit <= 0)
    throw invalid('exposureLimit', 'entier positif (XOF)');
  return BigInt(limit);
}
