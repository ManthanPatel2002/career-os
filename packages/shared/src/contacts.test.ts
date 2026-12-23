import { describe, expect, it } from 'vitest';
import { contactStage, relationshipOf, whatsappLink } from './contacts';

describe('what the records say about a contact', () => {
  const now = new Date('2026-06-01T10:00:00Z');
  const ago = (d: number) => new Date(+now - d * 86400_000);
  const e = (direction: string, channel: string, d: number) => ({ direction, channel, occurredAt: ago(d) });
  it('names the stage: a due follow-up first, then a draft, then nobody wrote yet', () => {
    expect(contactStage({ status: 'contacted', nextFollowUpAt: ago(1) }, 2, now)).toBe('follow_up');
    expect(contactStage({ status: 'new', createdAt: ago(5) }, 1, now)).toBe('drafted');
    expect(contactStage({ status: 'new', createdAt: ago(5) }, 0, now)).toBe('not_contacted');
    expect(contactStage({ status: 'new', createdAt: ago(0.2) }, 0, now)).toBeNull();
    expect(contactStage({ status: 'archived', nextFollowUpAt: ago(1) }, 1, now)).toBeNull();
  });
  it('counts the relationship from recorded talks of the last year only', () => {
    expect(relationshipOf([], now).level).toBe('none');
    expect(relationshipOf([e('outbound', 'email', 3), e('outbound', 'email', 1)], now)).toMatchObject({ level: 'one_sided', to: 2, from: 0 });
    expect(relationshipOf([e('outbound', 'email', 3), e('inbound', 'email', 1)], now).level).toBe('started');
    expect(relationshipOf([e('outbound', 'call', 3)], now).level).toBe('good');
    expect(relationshipOf([e('inbound', 'email', 400)], now).level).toBe('none');
    const many = [1, 2, 3, 4, 5].flatMap((d) => [e('outbound', 'email', d), e('inbound', d === 5 ? 'meeting' : 'email', d)]);
    expect(relationshipOf(many, now).level).toBe('strong');
  });
  it('makes a WhatsApp address only from a number with its country code', () => {
    expect(whatsappLink('+91 90000 00001', 'Hi & hello')).toBe('https://wa.me/919000000001?text=Hi%20%26%20hello');
    expect(whatsappLink('0091 9000000001')).toBe('https://wa.me/919000000001');
    expect(whatsappLink('90000 00001')).toBeNull();
    expect(whatsappLink(null)).toBeNull();
  });
});
