// Fichier volontairement fautif : une fonctionnalité qui importe le code
// interne d'une autre.
import { forbidden } from '../../../demo/core/domain/forbidden';

export const leak = forbidden;
