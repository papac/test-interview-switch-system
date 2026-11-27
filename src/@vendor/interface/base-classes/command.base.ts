import { randomUUID } from 'node:crypto';
import { currentContext } from '@vendor/infrastructure/adapters/logger/context';

export type CommandProps<T> = Omit<T, 'correlationId'> & Partial<Command>;

/**
 * Demande de modification. `correlationId` relie la commande à la requête HTTP
 * d'origine, pour la retrouver dans les logs et l'audit.
 */
export abstract class Command {
  public readonly correlationId: string;

  protected constructor(props: { correlationId?: string } = {}) {
    this.correlationId =
      props.correlationId ?? currentContext().trace_id ?? randomUUID();
  }
}
