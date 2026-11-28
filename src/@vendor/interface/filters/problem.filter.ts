import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { DomainError, ErrorCode } from '@vendor/domain';
import { LedgerUnavailableError } from '@vendor/domain/ports';
import { currentContext } from '@vendor/infrastructure/adapters/logger/context';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  INVALID_SIGNATURE: 401,
  REQUEST_EXPIRED: 401,
  FORBIDDEN: 403,
  FEATURE_DISABLED: 403,
  NOT_FOUND: 404,
  IDEMPOTENCY_CONFLICT: 409,
  ALREADY_EXISTS: 409,
  CYCLE_CLOSED: 409,
  INVALID_TRANSITION: 409,
  EXPOSURE_LIMIT_EXCEEDED: 422,
  INVALID_RECEIVER: 422,
  RECEIVER_UNAVAILABLE: 422,
  AUTH_UNAVAILABLE: 503,
  LEDGER_UNAVAILABLE: 503,
};

const HTTP_CODES: Record<number, ErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'INVALID_TRANSITION',
};

type Problem = {
  type: string;
  title: string;
  status: number;
  code: string;
  detail?: string;
  traceId?: string;
};

/**
 * Transforme toute erreur en réponse JSON standard (RFC 9457), avec un `code`
 * stable que les participants peuvent tester.
 */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger('http');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse();
    const problem = this.toProblem(exception);
    response
      .status(problem.status)
      .type('application/problem+json')
      .send(JSON.stringify(problem));
  }

  private toProblem(exception: unknown): Problem {
    const traceId = currentContext().trace_id;
    if (exception instanceof DomainError) {
      const status = STATUS[exception.code];
      return {
        type: `urn:switch:error:${exception.code}`,
        title: exception.code,
        status,
        code: exception.code,
        detail: exception.message,
        traceId,
      };
    }
    if (exception instanceof LedgerUnavailableError) {
      this.logger.warn({ err: exception.message }, 'http.ledger_unavailable');
      return {
        type: 'urn:switch:error:LEDGER_UNAVAILABLE',
        title: 'LEDGER_UNAVAILABLE',
        status: 503,
        code: 'LEDGER_UNAVAILABLE',
        detail: 'ledger temporarily unavailable, retry later',
        traceId,
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = HTTP_CODES[status] ?? 'VALIDATION_FAILED';
      return {
        type: `urn:switch:error:${code}`,
        title: code,
        status,
        code,
        detail: exception.message,
        traceId,
      };
    }
    this.logger.error(
      { err: exception instanceof Error ? exception.name : 'unknown' },
      'http.unhandled_error',
    );
    return {
      type: 'urn:switch:error:INTERNAL',
      title: 'INTERNAL',
      status: 500,
      code: 'INTERNAL',
      traceId,
    };
  }
}
