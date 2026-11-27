// Fixture volontairement fautive : une fonctionnalité qui importe l'intérieur d'une autre.
import { forbidden } from '../../../demo/core/domain/forbidden';

export const leak = forbidden;
