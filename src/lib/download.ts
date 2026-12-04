/**
 * Hands a generated file (a poster, a picture of the map) to the person using the app.
 *
 * In an ordinary browser tab that is a normal download. Some hosts run the app in a
 * sandbox that silently drops downloads a page starts and offer their own save service
 * instead; the Claude preview does this at `window.claude.use('downloads')`. When that
 * service is there, the file goes through it, and the host asks the person to confirm.
 * Nothing depends on the host: without it, the browser path runs as before.
 */

export class DownloadError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'DownloadError';
  }
}

/** The host's lookup for optional services. Resolves null when a service is not available. */
export type HostUse = (name: string) => Promise<unknown>;
type HostSaveService = { save(request: { filename: string; data: Blob }): Promise<unknown> };

function hostLookup(): HostUse | null {
  const use = (globalThis as { claude?: { use?: unknown } }).claude?.use;
  return typeof use === 'function' ? (use as HostUse) : null;
}

/** What to tell the person when the host refuses a save. */
export function refusalMessage(code: string): string {
  switch (code) {
    case 'host_unavailable':
      return 'This app cannot save files. Open District Atlas in a browser on a computer to save it.';
    case 'rate_limited':
      return 'Another save is still waiting for an answer. Finish that one, then try again.';
    case 'too_large':
      return 'The file is too large to save here. Try a smaller size or a lower resolution.';
    case 'rejected_extension':
    case 'extension_not_enabled':
      return 'This kind of file cannot be saved here.';
    default:
      return 'The file could not be saved here. Open District Atlas in a browser tab to save it.';
  }
}

/**
 * Offers the file through the host's save service. Resolves "saved" when the person
 * accepts, "declined" when they say no, and "no-service" when the host has none.
 * Any other refusal is thrown as a DownloadError with a message fit to show.
 */
export async function saveThroughHost(
  lookup: HostUse,
  blob: Blob,
  fileName: string,
): Promise<'saved' | 'declined' | 'no-service'> {
  const service = (await lookup('downloads')) as HostSaveService | null;
  if (!service || typeof service.save !== 'function') return 'no-service';
  try {
    await service.save({ filename: fileName, data: blob });
    return 'saved';
  } catch (cause) {
    const code = String((cause as { code?: unknown } | null)?.code ?? 'unavailable');
    if (code === 'declined') return 'declined';
    throw new DownloadError(refusalMessage(code), code);
  }
}

function saveThroughBrowser(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Saves the file. Resolves false only when the person declined the host's prompt;
 * throws a DownloadError when the file could not be offered at all.
 */
export async function download(blob: Blob, fileName: string): Promise<boolean> {
  const lookup = hostLookup();
  if (!lookup) {
    saveThroughBrowser(blob, fileName);
    return true;
  }
  const outcome = await saveThroughHost(lookup, blob, fileName);
  // A host that sandboxes the page but offers no save service would drop a browser
  // download without a word, so say so instead of pretending.
  if (outcome === 'no-service')
    throw new DownloadError(refusalMessage('unavailable'), 'unavailable');
  return outcome === 'saved';
}
