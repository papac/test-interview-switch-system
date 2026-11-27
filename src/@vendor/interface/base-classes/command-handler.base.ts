import { Command } from './command.base';

/** Gestionnaire de commande : adapte la commande au service applicatif (core/application/services). */
export abstract class CommandHandlerBase<
  C extends Command = Command,
  R = unknown,
> {
  abstract process(command: C): Promise<R>;

  execute(command: C): Promise<R> {
    return this.process(command);
  }
}
