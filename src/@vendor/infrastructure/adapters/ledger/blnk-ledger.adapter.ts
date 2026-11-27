import { Logger } from '@nestjs/common';
import { request } from 'undici';
import {
  LedgerPort,
  LedgerTransfer,
  LedgerUnavailableError,
  TransferOutcome,
} from '@vendor/domain/ports';

export type BlnkOptions = {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  currency?: string;
};

type BlnkResponse = { status: number; body: any };

/**
 * Adaptateur Blnk (design §6). Toutes les écritures sont synchrones (`skip_queue: true`) :
 * Blnk décide sous son verrou de solde et renvoie l'issue dans la réponse HTTP.
 * Réponses observées sur 0.15.6 : 201 APPLIED, 400 TXN_INSUFFICIENT_FUNDS, 409 TXN_DUPLICATE_REFERENCE.
 */
export class BlnkLedgerAdapter implements LedgerPort {
  private readonly logger = new Logger('ledger');
  private readonly timeoutMs: number;
  private readonly currency: string;

  constructor(private readonly opts: BlnkOptions) {
    this.timeoutMs = opts.timeoutMs ?? 5_000;
    this.currency = opts.currency ?? 'XOF';
  }

  async ensureLedger(name: string): Promise<string> {
    for (let offset = 0; ; offset += 100) {
      const page = await this.call(
        'GET',
        `/ledgers?limit=100&offset=${offset}`,
      );
      const ledgers: { ledger_id: string; name: string }[] = Array.isArray(
        page.body,
      )
        ? page.body
        : [];
      const found = ledgers.find((l) => l.name === name);
      if (found) return found.ledger_id;
      if (ledgers.length < 100) break;
    }
    const created = await this.expectOk(
      await this.call('POST', '/ledgers', { name, meta_data: { name } }),
    );
    return created.ledger_id;
  }

  async createBalance(
    ledgerId: string,
    metadata: Record<string, string>,
  ): Promise<string> {
    const created = await this.expectOk(
      await this.call('POST', '/balances', {
        ledger_id: ledgerId,
        currency: this.currency,
        meta_data: metadata,
      }),
    );
    return created.balance_id;
  }

  async transfer(t: LedgerTransfer): Promise<TransferOutcome> {
    const started = Date.now();
    const res = await this.call('POST', '/transactions', {
      precise_amount: Number(t.amount),
      precision: 1,
      currency: this.currency,
      reference: t.reference,
      source: t.source,
      destination: t.destination,
      allow_overdraft: t.allowOverdraft,
      skip_queue: true,
      description: t.reference,
      meta_data: t.metadata,
    });
    const code: string | undefined = res.body?.error_detail?.code;
    let outcome: TransferOutcome;
    if (res.status === 201 || res.status === 200)
      outcome = { kind: 'APPLIED', ledgerTxnId: res.body.transaction_id };
    else if (code === 'TXN_INSUFFICIENT_FUNDS')
      outcome = { kind: 'INSUFFICIENT_FUNDS' };
    else if (code === 'TXN_DUPLICATE_REFERENCE')
      outcome = { kind: 'DUPLICATE' };
    else
      throw new LedgerUnavailableError(
        `unexpected Blnk response ${res.status} ${code ?? ''}`.trim(),
      );
    this.logger.log(
      {
        reference: t.reference,
        outcome: outcome.kind,
        duration_ms: Date.now() - started,
      },
      'ledger.transfer',
    );
    return outcome;
  }

  async getBalance(balanceId: string): Promise<bigint> {
    const b = await this.expectOk(
      await this.call('GET', `/balances/${encodeURIComponent(balanceId)}`),
    );
    return BigInt(b.balance);
  }

  async getBalanceAt(balanceId: string, at: Date): Promise<bigint> {
    const b = await this.expectOk(
      await this.call(
        'GET',
        `/balances/${encodeURIComponent(balanceId)}/at?timestamp=${encodeURIComponent(at.toISOString())}`,
      ),
    );
    return BigInt(b.balance.balance);
  }

  private async expectOk(res: BlnkResponse): Promise<any> {
    if (res.status >= 200 && res.status < 300) return res.body;
    throw new LedgerUnavailableError(`Blnk responded ${res.status}`);
  }

  private async call(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<BlnkResponse> {
    try {
      const res = await request(`${this.opts.baseUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          'x-blnk-key': this.opts.apiKey,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        headersTimeout: this.timeoutMs,
        bodyTimeout: this.timeoutMs,
      });
      const text = await res.body.text();
      if (res.statusCode >= 500)
        throw new LedgerUnavailableError(`Blnk responded ${res.statusCode}`);
      return {
        status: res.statusCode,
        body: text ? JSON.parse(text) : undefined,
      };
    } catch (e) {
      if (e instanceof LedgerUnavailableError) throw e;
      throw new LedgerUnavailableError(
        `Blnk unreachable: ${(e as Error).message}`,
        { cause: e },
      );
    }
  }
}
