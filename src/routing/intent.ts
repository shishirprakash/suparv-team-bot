import type { RoleId } from '../types';

export type ApprovalKind = 'approve' | 'reject' | 'hold' | 'changes' | 'undo' | 'continue';

export type Intent =
  | { kind: 'image_upload'; assignTo: 'mira'; reason: string }
  | { kind: 'code_request'; assignTo: 'dev'; reason: string }
  | { kind: 'rental_text'; assignTo: 'anya'; reason: string }
  | { kind: 'blog_request'; assignTo: 'anya'; topic: string; reason: string }
  | { kind: 'blog_publish'; mentioned: 'shraddha' | 'shishir' | null; reason: string }
  | { kind: 'unpublish_request'; assignTo: 'anya'; target: { kind: 'rentalItem' | 'blogPost'; slug: string; url: string }; reason: string }
  | { kind: 'approval'; target: ApprovalKind; reason: string }
  | { kind: 'question'; assignTo: 'ricky'; reason: string }
  | { kind: 'small_talk'; assignTo: 'ricky'; reason: string }
  | { kind: 'ignore'; reason: string };

/**
 * Parse a suparv.in URL into a (kind, slug) target.
 * Accepts http/https, with or without www., trailing slashes, and query strings.
 * Returns null if the URL doesn't look like a rental or blog page.
 */
export function parseSuparvUrl(
  raw: string,
): { kind: 'rentalItem' | 'blogPost'; slug: string; url: string } | null {
  // Strip Slack's <url|label> or <url> wrappers.
  const unwrapped = raw.replace(/^<([^|>]+)(\|[^>]*)?>$/, '$1');
  let u: URL;
  try {
    u = new URL(unwrapped);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'suparv.in' && host !== 'studio.suparv.in') return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const [section, slugRaw] = parts;
  const slug = decodeURIComponent(slugRaw!).replace(/\/$/, '');
  if (!slug || !/^[a-z0-9-]+$/i.test(slug)) return null;
  if (section === 'rentals') return { kind: 'rentalItem', slug, url: unwrapped };
  if (section === 'blog' || section === 'blogs') return { kind: 'blogPost', slug, url: unwrapped };
  return null;
}

const UNPUBLISH_KEYWORDS = /\b(unpublish|unlist|delete|remove|take[\s-]?down|takedown|hide|pull)\b/i;

interface IntentInput {
  text: string;
  hasFiles: boolean;
  fileTypes: string[]; // mime types
  fromUserId: string | null;
  isBot: boolean;
  /** Slack user IDs of Shraddha and Shishir, for @-mention detection. */
  shraddhaUserId?: string | null;
  shishirUserId?: string | null;
  /** Whether this message is inside an existing tracked thread. */
  inTrackedThread?: boolean;
}

/**
 * Cheap rule-based intent classification. No LLM call.
 */
export function classify(input: IntentInput): Intent {
  if (input.isBot) {
    return { kind: 'ignore', reason: 'sender is a bot' };
  }

  const raw = (input.text ?? '').trim();
  const t = raw.toLowerCase();

  // --- Unpublish requests: a suparv.in URL + an unpublish-style keyword.
  // We require BOTH the URL and the keyword so a bare link can still be small talk.
  const urls = raw.match(/<https?:\/\/[^>|]+(?:\|[^>]*)?>|https?:\/\/\S+/gi) ?? [];
  for (const candidate of urls) {
    const parsed = parseSuparvUrl(candidate);
    if (!parsed) continue;
    if (UNPUBLISH_KEYWORDS.test(t)) {
      return {
        kind: 'unpublish_request',
        assignTo: 'anya',
        target: parsed,
        reason: 'suparv.in URL + unpublish keyword',
      };
    }
  }

  // --- Confirm word (used by the unpublish flow to actually delete)
  if (/^confirm\b/.test(t)) return { kind: 'approval', target: 'approve', reason: 'literal confirm' };

  // --- Approvals (only meaningful inside a tracked thread, but we classify and let the router filter)
  if (/^approve(d)?\b/.test(t)) return { kind: 'approval', target: 'approve', reason: 'literal approve' };
  if (/^reject(ed)?\b/.test(t)) return { kind: 'approval', target: 'reject', reason: 'literal reject' };
  if (/^hold\b/.test(t)) return { kind: 'approval', target: 'hold', reason: 'literal hold' };
  if (/^changes?:/.test(t)) return { kind: 'approval', target: 'changes', reason: 'changes: prefix' };
  if (/^undo\b/.test(t)) return { kind: 'approval', target: 'undo', reason: 'literal undo' };
  if (/^continue\b/.test(t)) return { kind: 'approval', target: 'continue', reason: 'literal continue (after pause)' };

  // --- Blog publish — any `publish` keyword from a human counts.
  // Thread context is the gate (router checks `tracked.kind === 'blog'`); the
  // earlier @-mention requirement was defensive overkill and confused users.
  // If a known Shraddha/Shishir Slack user ID is configured AND mentioned, we
  // record it for the ledger; otherwise default to "shraddha" as the actor.
  if (/\bpublish\b/.test(t)) {
    const mentionedShraddha = input.shraddhaUserId ? raw.includes(`<@${input.shraddhaUserId}>`) : false;
    const mentionedShishir = input.shishirUserId ? raw.includes(`<@${input.shishirUserId}>`) : false;
    return {
      kind: 'blog_publish',
      mentioned: mentionedShishir ? 'shishir' : mentionedShraddha ? 'shraddha' : null,
      reason: 'publish keyword',
    };
  }

  // --- Image uploads → Mira
  if (input.hasFiles && input.fileTypes.some((m) => m.startsWith('image/'))) {
    return { kind: 'image_upload', assignTo: 'mira', reason: 'image file attached' };
  }

  // --- Blog drafting request ("write a blog about X")
  const blogMatch = raw.match(/\b(?:write|draft|create|compose)\b[^.\n]*\b(?:blog|article|post)\b[^.\n]*?(?:about|on|for|covering)\s+(.+?)(?:[.?!]|$)/i);
  if (blogMatch && blogMatch[1]) {
    return {
      kind: 'blog_request',
      assignTo: 'anya',
      topic: blogMatch[1].trim(),
      reason: 'blog request matched',
    };
  }

  // --- Code / feature requests
  const codeKeywords = [
    /\bfix\b/, /\bbug\b/, /\bbroken\b/,
    /\bdeploy\b/, /\bbuild\b/, /\brollback\b/,
    /\badd\s+(a\s+)?(button|page|section|filter|feature|field)/,
    /\bupdate\s+(the\s+)?(site|website|page|code|schema)/,
    /\bschema\b/, /\bsanity\s+schema\b/,
    /\bvercel\b/, /\bgithub\b/,
    /\bsitemap\b/, /\brobots\.txt\b/,
    /\bmobile\s+(issue|broken|bug|fix)/,
  ];
  if (codeKeywords.some((re) => re.test(t))) {
    return { kind: 'code_request', assignTo: 'dev', reason: 'code/feature keyword match' };
  }

  // --- Catalog-text requests → Anya
  const catalogKeywords = [
    /\btitle\b/, /\bdescription\b/, /\bcopy\b/, /\bcaption\b/,
    /\bseo\b/, /\bmeta\b/, /\balt\s*text\b/,
    /\b(lehenga|jewelry|jewellery|rental|listing)\b/,
  ];
  if (catalogKeywords.some((re) => re.test(t))) {
    return { kind: 'rental_text', assignTo: 'anya', reason: 'catalog keyword match' };
  }

  // --- Questions and small talk
  if (/[?]\s*$/.test(raw)) {
    return { kind: 'question', assignTo: 'ricky', reason: 'ends with question mark' };
  }
  const wordCount = t.split(/\s+/).filter(Boolean).length;
  if (wordCount > 0 && wordCount <= 5) {
    return { kind: 'small_talk', assignTo: 'ricky', reason: 'short utterance, no signal' };
  }
  return { kind: 'small_talk', assignTo: 'ricky', reason: 'no specific signal' };
}
