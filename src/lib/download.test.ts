import { describe, expect, it, vi } from 'vitest';
import { DownloadError, refusalMessage, saveThroughHost, type HostUse } from './download';

const file = new Blob(['poster'], { type: 'application/pdf' });
const hostWith = (save: (request: { filename: string; data: Blob }) => Promise<unknown>): HostUse =>
  vi.fn(async (name: string) => (name === 'downloads' ? { save } : null));

describe('saveThroughHost', () => {
  it('hands the file and its name to the host and reports it saved', async () => {
    const save = vi.fn(async () => ({ status: 'saved' }));
    await expect(saveThroughHost(hostWith(save), file, 'Poster.pdf')).resolves.toBe('saved');
    expect(save).toHaveBeenCalledWith({ filename: 'Poster.pdf', data: file });
  });

  it('treats a "no" from the person as an answer, not an error', async () => {
    const save = async () => Promise.reject({ code: 'declined', message: 'viewer declined' });
    await expect(saveThroughHost(hostWith(save), file, 'Poster.pdf')).resolves.toBe('declined');
  });

  it('reports a host with no save service', async () => {
    await expect(saveThroughHost(async () => null, file, 'Poster.pdf')).resolves.toBe('no-service');
  });

  it('turns every other refusal into a message a person can act on', async () => {
    for (const code of [
      'host_unavailable',
      'rate_limited',
      'too_large',
      'rejected_extension',
      'bad_request',
    ]) {
      const save = async () => Promise.reject({ code });
      const failure = await saveThroughHost(hostWith(save), file, 'Poster.pdf').catch(
        (e: unknown) => e,
      );
      expect(failure).toBeInstanceOf(DownloadError);
      expect((failure as DownloadError).code).toBe(code);
      expect((failure as DownloadError).message).toBe(refusalMessage(code));
    }
    // An error with no code at all is treated as "unavailable".
    const failure = await saveThroughHost(
      hostWith(async () => Promise.reject(new Error('boom'))),
      file,
      'Poster.pdf',
    ).catch((e: unknown) => e);
    expect((failure as DownloadError).code).toBe('unavailable');
  });
});
