import { Command } from './command.base';

/**
 * Base des gestionnaires de commande : ils passent la commande au service
 * applicatif qui fait le travail.
 */
export abstract class CommandHandlerBase<
  C extends Command = Command,
  R = unknown,
> {
  abstract process(command: C): Promise<R>;

  execute(command: C): Promise<R> {
    return this.process(command);
  }
}
