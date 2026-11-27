/**
 * Restitution : retrouver un paiement dans les logs à partir de sa référence, à travers tous les services,
 * sans donnée sensible.
 */
import { freshCycle } from '../support/cycle';
import { ParticipantClient } from '../support/participant-client';
import { waitUntil } from '../support/stack';

const LOKI = process.env.LOKI_URL ?? 'http://localhost:13100';

async function lokiLines(
  logql: string,
): Promise<{ service: string; line: string }[]> {
  const params = new URLSearchParams({
    query: logql,
    start: String((Date.now() - 15 * 60_000) * 1e6),
    limit: '1000',
    direction: 'forward',
  });
  const res = await fetch(`${LOKI}/loki/api/v1/query_range?${params}`);
  const json = (await res.json()) as {
    data: {
      result: { stream: Record<string, string>; values: [string, string][] }[];
    };
  };
  return json.data.result.flatMap((r) =>
    r.values.map(([, line]) => ({ service: r.stream.service ?? '', line })),
  );
}

describe('12 — suivre un paiement dans les logs', () => {
  beforeAll(freshCycle);

  it('finds the payment by reference in switch-api, switch-notifier and participant-sim logs, under one trace, without secrets', async () => {
    const phone = '+2250700009999';
    const res = await ParticipantClient.for('alpha-pay').sendPayment({
      receiver: 'beta-mobile',
      amount: 1234,
      payer: { name: 'Awa Test', phone },
    });
    expect(res.status).toBe(201);
    const ref: string = res.body.reference;

    const lines = await waitUntil(
      async () => {
        const l = await lokiLines(
          `{app="switch"} | json | payment_ref="${ref}"`,
        );
        const services = new Set(l.map((x) => x.service));
        return ['switch-api', 'switch-notifier', 'participant-sim'].every((s) =>
          services.has(s),
        )
          ? l
          : undefined;
      },
      30_000,
      1_000,
    );

    const traceIds = new Set(lines.map((l) => JSON.parse(l.line).trace_id));
    expect(traceIds.size).toBe(1);
    const all = lines.map((l) => l.line).join('\n');
    expect(all).not.toContain('Bearer ');
    expect(all).not.toContain(phone);
    expect(all).not.toContain('Awa Test');
  });
});
