import { randomBytes } from 'node:crypto';

/** Contexte de trace W3C (https://www.w3.org/TR/trace-context/). */
export type TraceContext = {
  traceId: string;
  spanId: string;
  traceparent: string;
};

const PATTERN = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/;

/** Reprend la trace entrante en ouvrant un nouveau span, ou démarre une nouvelle trace. */
export function continueTrace(incoming?: string | null): TraceContext {
  const match = incoming ? PATTERN.exec(incoming) : null;
  const traceId = match?.[1] ?? randomBytes(16).toString('hex');
  const spanId = randomBytes(8).toString('hex');
  return { traceId, spanId, traceparent: `00-${traceId}-${spanId}-01` };
}
