import { writeClient, canWriteToSanity, SanityWriteUnavailableError } from './client';
import { log } from '../services/logger';

/** Slim shape of a rental draft Anya produces. */
export interface RentalDraft {
  name: string;
  slug: string;
  category: 'lehenga' | 'jewelry';
  occasions?: Array<'wedding' | 'reception' | 'mehendi' | 'party'>;
  description?: string;
  sizeNotes?: string;
  depositNote?: string;
  priceBand?: 'budget' | 'mid' | 'premium';
  featured?: boolean;
  // Image asset _ids (from a separate upload step). Without these, the draft is text-only.
  imageAssetIds?: string[];
}

/**
 * Sanity requires a unique `_key` on every item in an array of objects, so
 * that Studio can address each one for editing. Plain string/number arrays
 * (like `occasions`) don't need it.
 */
function generateKey(): string {
  // 12 lowercase-hex chars is plenty unique for an array of <20 images.
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-6);
}

function toSanityDoc(draft: RentalDraft): Record<string, unknown> {
  return {
    _type: 'rentalItem',
    name: draft.name,
    slug: { _type: 'slug', current: draft.slug },
    category: draft.category,
    occasions: draft.occasions ?? [],
    description: draft.description ?? '',
    sizeNotes: draft.sizeNotes ?? '',
    depositNote: draft.depositNote ?? '',
    priceBand: draft.priceBand,
    featured: draft.featured ?? false,
    images: (draft.imageAssetIds ?? []).map((id) => ({
      _key: generateKey(),
      _type: 'image',
      asset: { _type: 'reference', _ref: id },
    })),
  };
}

export async function createRentalDraft(draft: RentalDraft): Promise<{ id: string; published: false }> {
  if (!canWriteToSanity()) {
    throw new SanityWriteUnavailableError(
      'Cannot create Sanity draft: safe-mode is on, or SANITY_WRITE_TOKEN is missing.',
    );
  }
  const client = writeClient();
  // Sanity convention: documents whose _id starts with "drafts." are drafts.
  const body = toSanityDoc(draft);
  const doc = {
    _id: `drafts.rental-${draft.slug}`,
    _type: 'rentalItem' as const,
    ...body,
  };
  const res = await client.createOrReplace(doc as { _id: string; _type: string } & Record<string, unknown>);
  log.info('anya', `created Sanity draft ${res._id}`);
  return { id: res._id, published: false };
}

export async function publishRentalDraft(draftId: string): Promise<{ id: string; published: true }> {
  if (!canWriteToSanity()) {
    throw new SanityWriteUnavailableError(
      'Cannot publish: safe-mode is on, or SANITY_WRITE_TOKEN is missing.',
    );
  }
  const client = writeClient();
  if (!draftId.startsWith('drafts.')) {
    throw new Error(`publishRentalDraft expects a drafts.* id, got ${draftId}`);
  }
  const publishedId = draftId.slice('drafts.'.length);
  // Fetch the draft, write it as the published doc, delete the draft.
  const draft = await client.getDocument(draftId);
  if (!draft) {
    throw new Error(`Draft ${draftId} not found`);
  }
  const { _id: _ignore, _rev: _alsoIgnore, ...rest } = draft as Record<string, unknown>;
  const tx = client.transaction();
  const published = { _id: publishedId, _type: 'rentalItem' as const, ...rest } as {
    _id: string;
    _type: string;
  } & Record<string, unknown>;
  tx.createOrReplace(published);
  tx.delete(draftId);
  await tx.commit();
  log.info('anya', `published Sanity doc ${publishedId} (was ${draftId})`);
  return { id: publishedId, published: true };
}
