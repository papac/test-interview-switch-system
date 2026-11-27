import { Query } from './query.base';

/**
 * Base des gestionnaires de lecture : ils passent la demande au service qui lit
 * les données.
 */
export abstract class QueryHandlerBase<Q extends Query = Query, R = unknown> {
  abstract handle(query: Q): Promise<R>;

  execute(query: Q): Promise<R> {
    return this.handle(query);
  }
}
