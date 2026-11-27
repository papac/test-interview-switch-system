import { ArgumentsHost, NotFoundException } from '@nestjs/common';
import { DomainError } from '@vendor/domain';
import { ProblemFilter } from '@vendor/interface/filters/problem.filter';

function fakeHost() {
  const res: { statusCode?: number; contentType?: string; body?: string } = {};
  const response = {
    status(code: number) {
      res.statusCode = code;
      return response;
    },
    type(t: string) {
      res.contentType = t;
      return response;
    },
    send(b: string) {
      res.body = b;
      return response;
    },
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/v1/payments' }) }),
  } as unknown as ArgumentsHost;
  return { host, res };
}

describe('ProblemFilter', () => {
  const filter = new ProblemFilter();

  it.each([
    ['EXPOSURE_LIMIT_EXCEEDED', 422],
    ['VALIDATION_FAILED', 400],
    ['INVALID_SIGNATURE', 401],
    ['FEATURE_DISABLED', 403],
    ['NOT_FOUND', 404],
    ['IDEMPOTENCY_CONFLICT', 409],
    ['AUTH_UNAVAILABLE', 503],
  ] as const)('maps %s to HTTP %i as problem+json', (code, status) => {
    const { host, res } = fakeHost();
    filter.catch(new DomainError(code, 'detail'), host);
    expect(res.statusCode).toBe(status);
    expect(res.contentType).toBe('application/problem+json');
    expect(JSON.parse(res.body!)).toMatchObject({ status, code, detail: 'detail' });
  });

  it('maps framework HTTP exceptions without leaking internals', () => {
    const { host, res } = fakeHost();
    filter.catch(new NotFoundException(), host);
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body!)).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('hides unexpected errors behind a generic 500', () => {
    const { host, res } = fakeHost();
    filter.catch(new Error('connection string postgres://secret'), host);
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('secret');
  });
});
