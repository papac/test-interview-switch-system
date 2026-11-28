import {
  InMemoryParticipants,
  participant,
} from '@tests/fakes/in-memory-cycles';
import {
  ReactivateParticipantService,
  UpdateParticipantService,
} from './update-participant.service';

describe('UpdateParticipantService', () => {
  it('change le nom et le webhook dans la fiche du participant', async () => {
    const directory = new InMemoryParticipants([participant('alpha-pay')]);
    const p = await new UpdateParticipantService(directory).execute(
      'alpha-pay',
      { name: 'Alpha Pay SA', webhookUrl: 'https://alpha.example/hooks' },
    );
    expect(p.name).toBe('Alpha Pay SA');
    expect(p.webhookUrl).toBe('https://alpha.example/hooks');
    expect((await directory.findByCode('alpha-pay'))!.webhookUrl).toBe(
      'https://alpha.example/hooks',
    );
  });

  it('refuse un corps vide, une URL invalide ou un participant inconnu', async () => {
    const directory = new InMemoryParticipants([participant('alpha-pay')]);
    const service = new UpdateParticipantService(directory);
    await expect(service.execute('alpha-pay', {})).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(
      service.execute('alpha-pay', { webhookUrl: 'nope' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      service.execute('inconnu', { name: 'x' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('ReactivateParticipantService', () => {
  it('remet un participant suspendu en ACTIVE', async () => {
    const directory = new InMemoryParticipants([
      participant('alpha-pay', { status: 'SUSPENDED' }),
    ]);
    const p = await new ReactivateParticipantService(directory).execute(
      'alpha-pay',
    );
    expect(p.status).toBe('ACTIVE');
    expect((await directory.findByCode('alpha-pay'))!.canSend()).toBe(true);
  });
});
