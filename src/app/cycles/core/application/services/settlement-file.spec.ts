import { buildSettlementFile, buildUsdcInstruction } from './settlement-file';

const positions = [
  { participantCode: 'gamma-bank', net: 30n },
  { participantCode: 'alpha-pay', net: -90n },
  { participantCode: 'beta-mobile', net: 60n },
  { participantCode: 'delta-wallet', net: 0n },
];
const cycle = { id: 'c-1', seq: 7, closedAt: new Date('2026-11-27T11:00:05Z') };

describe('settlement file', () => {
  it('lists every participant with its net position and direction, sorted by code', () => {
    const file = buildSettlementFile(cycle, positions);
    expect(JSON.parse(file.json)).toEqual({
      cycle: { id: 'c-1', seq: 7 },
      closedAt: '2026-11-27T11:00:05.000Z',
      currency: 'XOF',
      positions: [
        { participant: 'alpha-pay', net: '-90', direction: 'PAY' },
        { participant: 'beta-mobile', net: '60', direction: 'RECEIVE' },
        { participant: 'delta-wallet', net: '0', direction: 'NONE' },
        { participant: 'gamma-bank', net: '30', direction: 'RECEIVE' },
      ],
      totals: { pay: '90', receive: '90' },
    });
    expect(file.csv).toBe(
      'participant,net,direction\nalpha-pay,-90,PAY\nbeta-mobile,60,RECEIVE\ndelta-wallet,0,NONE\ngamma-bank,30,RECEIVE\n',
    );
  });

  it('produces a stable SHA-256 for the same content', () => {
    expect(buildSettlementFile(cycle, positions).sha256).toBe(
      buildSettlementFile(cycle, [...positions].reverse()).sha256,
    );
    expect(buildSettlementFile(cycle, positions).sha256).toMatch(
      /^[0-9a-f]{64}$/,
    );
  });

  it('converts positions to a simulated USDC instruction at a fixed rate', () => {
    const usdc = JSON.parse(
      buildUsdcInstruction(
        cycle,
        [
          { participantCode: 'gamma-bank', net: 30_000n },
          { participantCode: 'alpha-pay', net: -600n },
        ],
        600,
      ),
    );
    expect(usdc).toEqual({
      cycle: { id: 'c-1', seq: 7 },
      rate: 600,
      simulated: true,
      instructions: [
        { participant: 'alpha-pay', usdc: '1.000000', direction: 'PAY' },
        { participant: 'gamma-bank', usdc: '50.000000', direction: 'RECEIVE' },
      ],
    });
  });
});
