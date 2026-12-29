import { describe, expect, it } from 'vitest';
import { isPublicHost, publicReader, robotsDisallows } from '../../common/public-fetch';

describe('isPublicHost (SSRF guard for job URL preview)', () => {
  it('rejects loopback, private, link-local and metadata addresses', async () => {
    for (const h of ['localhost', 'app.localhost', '127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '[::1]', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', 'db.internal', 'printer.local']) {
      expect(await isPublicHost(h), h).toBe(false);
    }
  });
  it('sees through every other way to write a private address', async () => {
    const all = ['::ffff:7f00:1', '::ffff:a00:1', '0:0:0:0:0:ffff:c0a8:1', '::ffff:0:7f00:1', '::7f00:1', '::127.0.0.1', '64:ff9b::7f00:1', '64:ff9b::a9fe:a9fe', '64:ff9b:1::1', '2002:7f00:1::', '2001:0:1::1', '0:0:0:0:0:0:0:1', 'fec0::1', 'fe80::1%eth0', 'ff02::1', '100::1', '2001:db8::1', '198.18.0.1', '192.0.0.1', '255.255.255.255'];
    for (const h of all) for (const x of [h, h.toUpperCase(), `[${h}]`]) expect(await isPublicHost(x), x).toBe(false);
    // As a web address writes them.
    for (const u of ['http://[::ffff:127.0.0.1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://127.1/']) expect(await isPublicHost(new URL(u).hostname), u).toBe(false);
  });
  it('accepts public IP literals', async () => {
    expect(await isPublicHost('8.8.8.8')).toBe(true);
    expect(await isPublicHost('2606:4700::1111')).toBe(true);
    for (const h of ['2a00:1450:4001:81b::200e', '::ffff:8.8.8.8', '64:ff9b::808:808', '2002:808:808::1', '100.63.0.1', '172.32.0.1', '198.20.0.1']) expect(await isPublicHost(h), h).toBe(true);
  });
  it('rejects names that do not resolve', async () => {
    expect(await isPublicHost('does-not-exist.invalid')).toBe(false);
  });
});

describe('robots.txt', () => {
  const txt = 'User-agent: *\nDisallow: /*?session=\nDisallow: /private\nAllow: /private/careers\nDisallow: /*.pdf$\n\nUser-agent: OtherBot\nDisallow: /';
  it('the longest rule wins, and wildcards block only what they match', () => {
    expect(robotsDisallows(txt, '/')).toBe(false);
    expect(robotsDisallows(txt, '/about')).toBe(false);
    expect(robotsDisallows(txt, '/about?session=1')).toBe(true);
    expect(robotsDisallows(txt, '/private/team')).toBe(true);
    expect(robotsDisallows(txt, '/private/careers')).toBe(false);
    expect(robotsDisallows(txt, '/a.pdf')).toBe(true);
    expect(robotsDisallows(txt, '/a.pdf?x')).toBe(false);
  });
  it('rules for CareerOS itself replace the general ones, and shared groups apply to every agent named', () => {
    expect(robotsDisallows('User-agent: *\nDisallow: /\n\nUser-agent: CareerOS\nDisallow: /x', '/about')).toBe(false);
    expect(robotsDisallows('User-agent: a\nUser-agent: *\nDisallow: /', '/about')).toBe(true);
    expect(robotsDisallows('', '/about')).toBe(false);
    expect(robotsDisallows('User-agent: *\nDisallow:', '/about')).toBe(false);
  });
});

describe('publicReader', () => {
  it('refuses closed sites, private addresses and unknown data hosts before any request', async () => {
    const get = publicReader();
    await expect(get('https://www.linkedin.com/company/acme', 'html')).rejects.toThrow('does not allow automated reading');
    await expect(get('http://acme.example/', 'html')).rejects.toThrow('Only https');
    await expect(get('https://127.0.0.1/', 'html')).rejects.toThrow('could not be reached');
    await expect(get('https://169.254.169.254/latest/meta-data', 'json')).rejects.toThrow('not a source');
  });
});
