import { afterEach, describe, expect, it } from 'vitest';
import { api, fileNameOf } from './api';
import { mockApi } from '@/test/render';

describe('api client (mocked fetch)', () => {
  afterEach(() => { document.cookie = 'cos_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT'; });

  it('sends the CSRF cookie value only on changes, and JSON bodies', async () => {
    document.cookie = 'cos_csrf=abc123';
    const calls = mockApi([{ path: '/jobs', body: [] }, { method: 'POST', path: '/jobs/import', status: 201, body: { id: '1' } }]);
    await api('/jobs');
    await api('/jobs/import', { body: { url: 'https://example.com/x' } });
    expect(calls[0].headers['x-csrf-token']).toBeUndefined();
    expect(calls[1]).toMatchObject({ method: 'POST', headers: { 'x-csrf-token': 'abc123', 'content-type': 'application/json' }, body: { url: 'https://example.com/x' } });
  });

  it('names the field and reason for a validation error', async () => {
    mockApi([{ method: 'PUT', path: '/portfolio/settings', status: 400, body: { message: 'Validation failed', issues: [{ path: 'path', message: 'A relative path ending in .json' }] } }]);
    await expect(api('/portfolio/settings', { method: 'PUT', body: {} })).rejects.toThrow('Validation failed: path: A relative path ending in .json');
  });

  it('uses the server message, or the status when there is none', async () => {
    mockApi([{ method: 'POST', path: '/a', status: 403, body: { message: 'This access token does not have the “prepare” scope.' } }, { method: 'POST', path: '/b', status: 500, body: null }]);
    await expect(api('/a', { body: {} })).rejects.toThrow(/prepare/);
    await expect(api('/b', { body: {} })).rejects.toThrow('CareerOS does not answer. Check that it is running, then try again.');
  });
});

describe('download names', () => {
  it('reads both forms of the header', () => {
    expect(fileNameOf("attachment; filename*=UTF-8''scope-b%C3%BCro.pdf")).toBe('scope-büro.pdf');
    expect(fileNameOf('attachment; filename="Resume v2.pdf"')).toBe('Resume v2.pdf');
    expect(fileNameOf('attachment; filename=a.csv; size=3')).toBe('a.csv');
    expect(fileNameOf("attachment; filename*=UTF-8''%E0%A4%A")).toBeNull();
    expect(fileNameOf(null)).toBeNull();
  });
});
