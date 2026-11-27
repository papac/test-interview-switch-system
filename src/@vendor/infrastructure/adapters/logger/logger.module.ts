import {
  DynamicModule,
  Injectable,
  MiddlewareConsumer,
  Module,
  NestMiddleware,
  NestModule,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import { AppConfig } from '@vendor/infrastructure/config/config';
import { runWithContext } from '@vendor/infrastructure/adapters/logger/context';
import { buildLoggerOptions } from '@vendor/infrastructure/adapters/logger/redaction';
import { continueTrace } from '@vendor/infrastructure/adapters/logger/traceparent';

/**
 * Ouvre un contexte de log pour chaque requête HTTP, avec la trace W3C reçue.
 */
@Injectable()
export class CorrelationMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const trace = continueTrace(req.header('traceparent'));
    res.setHeader('traceparent', trace.traceparent);
    runWithContext(
      {
        trace_id: trace.traceId,
        span_id: trace.spanId,
        traceparent: trace.traceparent,
      },
      next,
    );
  }
}

@Module({})
export class LoggerModule implements NestModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: LoggerModule,
      imports: [
        PinoLoggerModule.forRoot({
          pinoHttp: {
            ...buildLoggerOptions({
              serviceName: config.serviceName,
              appEnv: config.appEnv,
              level: config.logLevel,
            }),
            autoLogging: {
              ignore: (req) => (req.url ?? '').startsWith('/health'),
            },
            serializers: {
              req: (req: { method: string; url: string }) => ({
                method: req.method,
                url: req.url,
              }),
              res: (res: { statusCode: number }) => ({
                statusCode: res.statusCode,
              }),
            },
            customSuccessMessage: () => 'http.request',
            customErrorMessage: () => 'http.request',
          },
        }),
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware).forRoutes('*');
  }
}
