import {
  InMemoryParticipants,
  participant,
} from '@tests/fakes/in-memory-cycles';
import { SuspendParticipantService } from './suspend-participant.service';

describe('SuspendParticipantService', () => {
  it('suspends an active participant', async () => {
    const dir = new InMemoryParticipants([participant('gamma-bank')]);
    const p = await new SuspendParticipantService(dir).execute('gamma-bank');
    expect(p.status).toBe('SUSPENDED');
    expect((await dir.findByCode('gamma-bank'))!.canSend()).toBe(false);
  });

  it('refuses an unknown participant', async () => {
    await expect(
      new SuspendParticipantService(new InMemoryParticipants([])).execute('x'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
