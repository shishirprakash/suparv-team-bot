/**
 * Unpublish helpers for both rentalItem and blogPost documents.
 *
 * "Unpublish" here means: remove the published doc AND any draft variant
 * (drafts.<id>) atomically. Image assets are intentionally NOT deleted —
 * they're cheap to keep, expensive to lose, and may be referenced elsewhere.
 *
 * Safe-mode + write-token guards mirror the rental flow.
 */
import { writeClient, readClient, canWriteToSanity, SanityWriteUnavailableError } from './client';
import { log } from '../services/logger';

export type UnpublishKind = 'rentalItem' | 'blogPost';

/** Slim summary of a doc we found by slug — used for the Slack confirm prompt. */
export interface FoundDoc {
  _id: string;
  _type: UnpublishKind;
  title: string; // either rental.name or blogPost.title
  slug: string;
  /** Whether a drafts.* sibling also exists. */
  hasDraft: boolean;
  /** drafts.* id if any */
  draftId?: string;
}

/**
 * Look up a doc by its (kind, slug). Checks published first, then drafts.
 * Returns null if nothing matches.
 */
export async function findBySlug(kind: UnpublishKind, slug: string): Promise<FoundDoc | null> {
  const client = readClient();
  const titleField = kind === 'rentalItem' ? 'name' : 'title';
  // Published doc
  const published = await client.fetch<
    { _id: string; title: string; slug: string } | null
  >(
    `*[_type == $kind && slug.current == $slug && !(_id in path("drafts.**"))][0]{
       _id,
       "title": ${titleField},
       "slug": slug.current
     }`,
    { kind, slug },
  );
  // Draft sibling (if any)
  const draft = await client.fetch<
    { _id: string; title: string; slug: string } | null
  >(
    `*[_type == $kind && slug.current == $slug && _id in path("drafts.**")][0]{
       _id,
       "title": ${titleField},
       "slug": slug.current
     }`,
    { kind, slug },
  );

  if (!published && !draft) return null;

  const primary = published ?? draft!;
  return {
    _id: primary._id,
    _type: kind,
    title: primary.title,
    slug: primary.slug,
    hasDraft: !!draft,
    draftId: draft?._id,
  };
}

export interface UnpublishResult {
  deletedIds: string[];
  kind: UnpublishKind;
  slug: string;
}

/**
 * Atomically delete the published doc and any draft sibling.
 * Caller must have already confirmed with the human.
 */
export async function unpublishBySlug(
  kind: UnpublishKind,
  slug: string,
): Promise<UnpublishResult> {
  if (!canWriteToSanity()) {
    throw new SanityWriteUnavailableError(
      'Cannot unpublish: safe-mode is on, or SANITY_WRITE_TOKEN is missing.',
    );
  }
  const found = await findBySlug(kind, slug);
  if (!found) {
    throw new Error(`No ${kind} found with slug "${slug}".`);
  }

  const client = writeClient();
  const tx = client.transaction();
  const deletedIds: string[] = [];
  tx.delete(found._id);
  deletedIds.push(found._id);
  if (found.hasDraft && found.draftId && found.draftId !== found._id) {
    tx.delete(found.draftId);
    deletedIds.push(found.draftId);
  }
  await tx.commit();
  log.info('anya', `unpublished ${kind} slug=${slug} deletedIds=${deletedIds.join(',')}`);
  return { deletedIds, kind, slug };
}
