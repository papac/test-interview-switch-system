import { WebhookInbox } from './webhook-inbox';

describe('WebhookInbox', () => {
  it('deduplicates redelivered events per participant', () => {
    const inbox = new WebhookInbox();
    expect(inbox.receive('alpha-pay', 'e1', {})).toBe(true);
    expect(inbox.receive('alpha-pay', 'e1', {})).toBe(false);
    expect(inbox.receive('beta-mobile', 'e1', {})).toBe(true);
    expect(inbox.eventIds('alpha-pay')).toEqual(['e1']);
  });
});
