import { Query } from './query.base';

/** Gestionnaire de requête : délègue la lecture au service applicatif ou à un modèle de lecture. */
export abstract class QueryHandlerBase<Q extends Query = Query, R = unknown> {
  abstract handle(query: Q): Promise<R>;

  execute(query: Q): Promise<R> {
    return this.handle(query);
  }
}
