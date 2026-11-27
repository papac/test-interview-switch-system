import { continueTrace } from '@vendor/infrastructure/adapters/logger/traceparent';

describe('continueTrace', () => {
  it('keeps the incoming trace id and opens a new span', () => {
    const incoming = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';
    const t = continueTrace(incoming);
    expect(t.traceId).toBe('0af7651916cd43dd8448eb211c80319c');
    expect(t.spanId).not.toBe('b7ad6b7169203331');
    expect(t.traceparent).toMatch(
      /^00-0af7651916cd43dd8448eb211c80319c-[0-9a-f]{16}-01$/,
    );
  });

  it('starts a new trace when the header is missing or malformed', () => {
    expect(continueTrace(undefined).traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(continueTrace('garbage').traceId).toMatch(/^[0-9a-f]{32}$/);
  });
});
