import { buildMime, payloadHash } from './email';

describe('email approval helpers', () => {
  it('payload hash changes when any sent field changes', () => {
    const base = { to: 'hr@example.com', subject: 'Hello', body: 'Body', attachmentIds: ['resume:1'] };
    expect(payloadHash(base)).toBe(payloadHash({ ...base, to: ' HR@example.com ' }));
    expect(payloadHash(base)).not.toBe(payloadHash({ ...base, body: 'Body!' }));
    expect(payloadHash(base)).not.toBe(payloadHash({ ...base, attachmentIds: [] }));
  });
  it('builds MIME and strips header injection', () => {
    const raw = Buffer.from(buildMime({ to: 'a@example.com\r\nBcc: evil@example.com', subject: 'Hi', body: 'x', attachments: [{ name: 'cv.pdf', mime: 'application/pdf', buf: Buffer.from('%PDF') }] }), 'base64url').toString();
    expect(raw).not.toMatch(/\r\nBcc:/);
    expect(raw).toContain('multipart/mixed');
    expect(raw).toContain('filename="cv.pdf"');
  });
});
