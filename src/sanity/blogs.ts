/**
 * blogPost create/publish helpers. Mirrors sanity/rentals.ts.
 *
 * Per DECISIONS.md #12, blogs never autopublish; the human must @-mention
 * Shraddha or Shishir with `publish` to greenlight. This module just does
 * the Sanity write — it doesn't enforce that gate (the router does).
 */
import { writeClient, canWriteToSanity, SanityWriteUnavailableError } from './client';
import { log } from '../services/logger';

export interface BlogPostDoc {
  title: string;
  slug: string;
  excerpt: string;
  tags: string[];
  bodyMarkdown: string;
}

/**
 * Convert a markdown body into a single-block Portable Text array.
 *
 * This is intentionally simple — the existing two blog posts on suparv.in
 * use richer Portable Text, but Studio supports a plain markdown-ish text
 * style and the website renderer will handle it. If we hit rendering
 * issues, the next iteration can swap in @portabletext/from-markdown.
 */
function bodyAsPortableText(markdown: string): Array<Record<string, unknown>> {
  // Split on blank lines into paragraphs; each becomes its own block.
  const paragraphs = markdown.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return paragraphs.map((para) => {
    // Treat lines starting with "## " as H2.
    const h2 = para.match(/^##\s+(.*)$/);
    if (h2) {
      return {
        _type: 'block',
        _key: randomKey(),
        style: 'h2',
        markDefs: [],
        children: [
          { _type: 'span', _key: randomKey(), text: h2[1], marks: [] },
        ],
      };
    }
    return {
      _type: 'block',
      _key: randomKey(),
      style: 'normal',
      markDefs: [],
      children: [
        { _type: 'span', _key: randomKey(), text: para, marks: [] },
      ],
    };
  });
}

function randomKey(): string {
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-6);
}

/**
 * Build a Sanity blogPost doc.
 *
 * The website's GROQ queries (in suparv-in/src/lib/sanity/queries.ts) filter
 * with `&& published == true`. So a blog is invisible on the live site unless
 * `published === true` is set on the doc. `publishedAt` is informational only.
 *
 * - For the draft (drafts.* doc): `published: false`. Studio shows it as Draft.
 * - For the published doc: `published: true` is set by publishBlogDraft before
 *   the createOrReplace, so the live site picks it up via ISR.
 */
function toSanityBlogDoc(post: BlogPostDoc, opts: { published: boolean }): Record<string, unknown> {
  return {
    _type: 'blogPost',
    title: post.title,
    slug: { _type: 'slug', current: post.slug },
    excerpt: post.excerpt,
    tags: post.tags,
    body: bodyAsPortableText(post.bodyMarkdown),
    published: opts.published,
    publishedAt: opts.published ? new Date().toISOString() : null,
  };
}

export async function createBlogDraft(post: BlogPostDoc): Promise<{ id: string; published: false }> {
  if (!canWriteToSanity()) {
    throw new SanityWriteUnavailableError(
      'Cannot create blog draft: safe-mode is on, or SANITY_WRITE_TOKEN is missing.',
    );
  }
  const client = writeClient();
  const body = toSanityBlogDoc(post, { published: false });
  const doc = {
    _id: `drafts.blog-${post.slug}`,
    _type: 'blogPost' as const,
    ...body,
  };
  const res = await client.createOrReplace(doc as { _id: string; _type: string } & Record<string, unknown>);
  log.info('anya', `created Sanity blog draft ${res._id}`);
  return { id: res._id, published: false };
}

export async function publishBlogDraft(draftId: string): Promise<{ id: string; published: true }> {
  if (!canWriteToSanity()) {
    throw new SanityWriteUnavailableError(
      'Cannot publish blog: safe-mode is on, or SANITY_WRITE_TOKEN is missing.',
    );
  }
  const client = writeClient();
  if (!draftId.startsWith('drafts.')) {
    throw new Error(`publishBlogDraft expects a drafts.* id, got ${draftId}`);
  }
  const publishedId = draftId.slice('drafts.'.length);
  const draft = await client.getDocument(draftId);
  if (!draft) {
    throw new Error(`Draft ${draftId} not found`);
  }
  const { _id: _ignore, _rev: _alsoIgnore, ...rest } = draft as Record<string, unknown>;
  const tx = client.transaction();
  // CRITICAL: the live site filters with `published == true`. Without this
  // flag set on the published doc, the blog is invisible to the site even
  // though it's in Sanity. Also refresh publishedAt to the moment of publish.
  const published = {
    _id: publishedId,
    _type: 'blogPost' as const,
    ...rest,
    published: true,
    publishedAt: new Date().toISOString(),
  } as { _id: string; _type: string } & Record<string, unknown>;
  tx.createOrReplace(published);
  tx.delete(draftId);
  await tx.commit();
  log.info('anya', `published blog ${publishedId} (was ${draftId})`);
  return { id: publishedId, published: true };
}
