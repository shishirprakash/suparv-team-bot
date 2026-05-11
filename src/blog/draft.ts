/**
 * Blog draft generation (Anya). Returns Markdown body + frontmatter fields.
 * Blogs are NEVER auto-published (decision 12) — always go through @-mention approval.
 */
import { ask } from '../models/anthropic';
import type { RoleId } from '../types';

export interface BlogDraft {
  title: string;
  slug: string;
  excerpt: string;
  tags: string[];
  bodyMarkdown: string;
  /** Anya's honest confidence in the topic match + factual accuracy. */
  confidence: 'high' | 'medium' | 'low';
}

const SYSTEM = `
You are Anya ✍️ writing for Suparv's blog (boutique in Varanasi: lehenga rentals, jewelry rentals, stitching).
Audience: brides, wedding guests, families in Varanasi and nearby. Voice: warm, refined.

Output MUST be JSON with EXACTLY these keys: title, slug, excerpt, tags, bodyMarkdown, confidence.
- title: <= 70 chars
- slug: kebab-case
- excerpt: 1-2 sentences (<= 220 chars)
- tags: 3-6 short tags
- bodyMarkdown: 400-700 words, markdown, with H2 subheads. Mention Suparv naturally at most twice. Do not fabricate specific prices, dates, or facts about the shop. If unsure about a fact, write generally.
- confidence: high if the topic is well-known and you're confident factually; medium if some claims are general inferences; low if topic is unclear or you'd need facts from Shraddha.

Do NOT include any text outside the JSON.
`.trim();

export async function generateBlogDraft(args: {
  topic: string;
  notesFromShraddha?: string;
  taskId: number;
  who: RoleId;
}): Promise<BlogDraft> {
  const prompt = [
    `Topic: ${args.topic}`,
    args.notesFromShraddha ? `Notes from Shraddha: ${args.notesFromShraddha}` : '',
    'Write the blog draft now.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await ask({
    role: args.who,
    task: args.taskId,
    purpose: 'blog_draft',
    system: SYSTEM,
    prompt,
    maxOutputTokens: 2500,
  });

  if (res.stubbed) {
    // Dry-run fallback: return a deterministic stub so the workflow can be
    // exercised without spend.
    return {
      title: `[stub] ${args.topic}`,
      slug: stubSlug(args.topic),
      excerpt: `(dry-run stub) A blog post about ${args.topic}, in Suparv's warm and refined voice.`,
      tags: ['stub', 'dry-run'],
      bodyMarkdown:
        `## Stub blog post\n\nDry-run is on (SUPARV_DRY_RUN=1). Real drafting will happen once models are enabled.\n\nTopic: **${args.topic}**\n\n_Anya, Suparv._`,
      confidence: 'low',
    };
  }

  return parseBlogJson(res.text);
}

function stubSlug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function parseBlogJson(raw: string): BlogDraft {
  // Strip markdown code fences if the model wrapped its output.
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<BlogDraft>;
  if (!parsed.title || !parsed.slug || !parsed.bodyMarkdown) {
    throw new Error('Blog draft is missing required fields (title/slug/bodyMarkdown).');
  }
  return {
    title: String(parsed.title),
    slug: String(parsed.slug),
    excerpt: String(parsed.excerpt ?? ''),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String) : [],
    bodyMarkdown: String(parsed.bodyMarkdown),
    confidence: (parsed.confidence as BlogDraft['confidence']) ?? 'medium',
  };
}
