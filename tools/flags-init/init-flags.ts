/**
 * Crée de façon idempotente les feature flags du switch dans Unleash (API admin) :
 *   payment-type.merchant  → alpha-pay, beta-mobile   (nouveau type de paiement)
 *   participant.onboarding → delta-wallet              (nouveau participant)
 *   settlement.usdc        → gamma-bank                (règlement en USDC, simulé)
 * Activés en `development` avec ciblage par participant (contrainte userId IN …) ; désactivés en `production`.
 */
const URL = process.env.UNLEASH_URL ?? 'http://unleash:4242';
const TOKEN = process.env.UNLEASH_ADMIN_TOKEN ?? '*:*.dev-unleash-admin-token';
const PROJECT = 'default';

export const FLAGS: {
  name: string;
  description: string;
  participants: string[];
}[] = [
  {
    name: 'payment-type.merchant',
    description: 'Nouveau type de paiement MERCHANT',
    participants: ['alpha-pay', 'beta-mobile'],
  },
  {
    name: 'participant.onboarding',
    description: 'Ouverture d’un nouveau participant',
    participants: ['delta-wallet'],
  },
  {
    name: 'settlement.usdc',
    description: 'Instruction de règlement en USDC (simulée)',
    participants: ['gamma-bank'],
  },
];

async function api(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${URL}${path}`, {
    method,
    headers: { authorization: TOKEN, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

async function ensureFlag(f: (typeof FLAGS)[number]): Promise<void> {
  const base = `/api/admin/projects/${PROJECT}/features`;
  const existing = await api('GET', `${base}/${f.name}`);
  if (existing.status === 404) {
    const created = await api('POST', base, {
      name: f.name,
      type: 'release',
      description: f.description,
    });
    if (created.status >= 300)
      throw new Error(
        `create ${f.name}: ${created.status} ${JSON.stringify(created.body)}`,
      );
  }
  const env = await api('GET', `${base}/${f.name}/environments/development`);
  if (!(env.body?.strategies ?? []).length) {
    const s = await api(
      'POST',
      `${base}/${f.name}/environments/development/strategies`,
      {
        name: 'flexibleRollout',
        constraints: [
          {
            contextName: 'userId',
            operator: 'IN',
            values: f.participants,
            caseInsensitive: false,
            inverted: false,
          },
        ],
        parameters: { rollout: '100', stickiness: 'default', groupId: f.name },
      },
    );
    if (s.status >= 300)
      throw new Error(
        `strategy ${f.name}: ${s.status} ${JSON.stringify(s.body)}`,
      );
    const on = await api(
      'POST',
      `${base}/${f.name}/environments/development/on`,
    );
    if (on.status >= 300) throw new Error(`enable ${f.name}: ${on.status}`);
  }
}

async function main(): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      for (const f of FLAGS) await ensureFlag(f);
      console.log(
        JSON.stringify({
          msg: 'flags-init.done',
          flags: FLAGS.map((f) => f.name),
        }),
      );
      return;
    } catch (e) {
      if (attempt >= 30) throw e;
      await new Promise((r) => setTimeout(r, 2_000));
    }
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(
      JSON.stringify({
        level: 'fatal',
        msg: 'flags-init.failed',
        err: (e as Error).message,
      }),
    );
    process.exit(1);
  });
}
