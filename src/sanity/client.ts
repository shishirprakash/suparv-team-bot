import { createClient, SanityClient } from '@sanity/client';
import { config, canWriteExternally } from '../config';
import { log } from '../services/logger';

/**
 * Two Sanity clients:
 *   - readClient: anonymous (uses public CDN), always available
 *   - writeClient: needs SANITY_WRITE_TOKEN, and safe-mode must be off
 */

let _read: SanityClient | null = null;
let _write: SanityClient | null = null;

export function readClient(): SanityClient {
  if (_read) return _read;
  _read = createClient({
    projectId: config.sanity.projectId,
    dataset: config.sanity.dataset,
    apiVersion: '2024-08-01',
    useCdn: true,
  });
  return _read;
}

export class SanityWriteUnavailableError extends Error {}

export function writeClient(): SanityClient {
  if (_write) return _write;
  if (config.safeMode) {
    throw new SanityWriteUnavailableError(
      'SUPARV_SAFE_MODE=1; refusing to construct a Sanity write client.',
    );
  }
  if (!config.sanity.writeToken) {
    throw new SanityWriteUnavailableError(
      'SANITY_WRITE_TOKEN missing; cannot construct write client.',
    );
  }
  _write = createClient({
    projectId: config.sanity.projectId,
    dataset: config.sanity.dataset,
    apiVersion: '2024-08-01',
    token: config.sanity.writeToken,
    useCdn: false,
  });
  log.info('anya', 'sanity write client initialised');
  return _write;
}

export function canWriteToSanity(): boolean {
  return canWriteExternally() && !!config.sanity.writeToken;
}
