import type { RentalDraftOutput } from './rental-draft';
import type { BlogDraft } from './draft';

/** Format Anya's rental draft as a tidy Slack message block. */
export function formatRentalDraft(d: RentalDraftOutput): string {
  return [
    `✍️ *Rental draft ready*  _(confidence: ${d.confidence})_`,
    `*Name:* ${d.name}`,
    `*Slug:* \`${d.slug}\``,
    `*Category:* ${d.category} · *Price band:* ${d.priceBand} · *Occasions:* ${d.occasions.join(', ') || '—'}`,
    `*Description:* ${d.description}`,
    `*Size:* ${d.sizeNotes || '—'}`,
    `*Deposit:* ${d.depositNote || '—'}`,
    `*SEO title:* ${d.seoTitle}`,
    `*Meta desc:* ${d.metaDescription}`,
    `*Alt text:* ${d.altText}`,
    `*Tags:* ${d.tags.join(', ')}`,
    '',
    `Reply \`approve\` to publish to Sanity, \`changes: <feedback>\` to revise, or \`reject\`.`,
  ].join('\n');
}

export function formatBlogDraft(b: BlogDraft): string {
  const preview = b.bodyMarkdown.slice(0, 500);
  return [
    `✍️ *Blog draft ready*  _(confidence: ${b.confidence})_`,
    `*Title:* ${b.title}`,
    `*Slug:* \`${b.slug}\``,
    `*Excerpt:* ${b.excerpt}`,
    `*Tags:* ${b.tags.join(', ')}`,
    '',
    `*Preview:*`,
    '```',
    preview + (b.bodyMarkdown.length > preview.length ? '\n…(truncated)' : ''),
    '```',
    '',
    `To publish, *@-mention* Shraddha or Shishir together with the word \`publish\` in a reply.`,
    `Example: \`@shraddha publish\` or \`@shishir publish\`.`,
    `Other options: \`changes: <feedback>\` or \`reject\`.`,
  ].join('\n');
}
