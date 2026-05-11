/**
 * Rental listing draft generation (Anya). Image-driven.
 * Output is validated against the rentalItem Sanity schema before any write.
 */
import { ask } from '../models/anthropic';
import { PERSONAS } from '../routing/personas';
import { voiceNotesBlock } from './voice-notes';
import type { RoleId } from '../types';

export interface RentalDraftOutput {
  name: string;
  slug: string;
  category: 'lehenga' | 'jewelry';
  occasions: Array<'wedding' | 'reception' | 'mehendi' | 'party'>;
  description: string;
  sizeNotes: string;
  depositNote: string;
  priceBand: 'budget' | 'mid' | 'premium';
  altText: string;
  seoTitle: string;
  metaDescription: string;
  tags: string[];
  confidence: 'high' | 'medium' | 'low';
}

const VALID_OCCASIONS = new Set(['wedding', 'reception', 'mehendi', 'party']);
const VALID_PRICE_BANDS = new Set(['budget', 'mid', 'premium']);

export async function generateRentalDraft(args: {
  notesFromShraddha?: string;
  images?: Array<{ mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string }>;
  taskId: number;
  who: RoleId;
}): Promise<RentalDraftOutput> {
  const promptLines: string[] = [
    'Examine the attached image(s) and produce a rental listing draft.',
  ];
  if (args.notesFromShraddha) {
    promptLines.push(`Notes from Shraddha: ${args.notesFromShraddha}`);
  } else {
    promptLines.push('No notes provided — infer reasonable defaults and mark confidence honestly.');
  }
  promptLines.push('Return JSON only.');

  const res = await ask({
    role: args.who,
    task: args.taskId,
    purpose: 'rental_draft',
    system: PERSONAS.anya + voiceNotesBlock(),
    prompt: promptLines.join('\n\n'),
    images: args.images,
    maxOutputTokens: 1200,
  });

  if (res.stubbed) {
    return stubDraft(args.notesFromShraddha);
  }

  return validateRentalJson(res.text);
}

function stubSlug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function stubDraft(notes?: string): RentalDraftOutput {
  const baseName = notes && notes.length > 4 ? notes.slice(0, 40) : 'Stub Heritage Lehenga';
  return {
    name: `[stub] ${baseName}`,
    slug: stubSlug(baseName) || 'stub-rental',
    category: 'lehenga',
    occasions: ['wedding'],
    description: '(dry-run stub) A handpicked piece from the Suparv collection. Real description will be drafted by Anya once models are enabled.',
    sizeNotes: 'Fits S–M',
    depositNote: 'Standard refundable deposit applies.',
    priceBand: 'mid',
    altText: 'Stub draft, dry-run mode, no real image analysis performed yet.',
    seoTitle: '[stub] Heritage Lehenga Rental | Suparv Varanasi',
    metaDescription: 'Stub rental listing in dry-run mode. Available for rent at Suparv, Varanasi. Browse our curated bridal collection.',
    tags: ['stub', 'dry-run'],
    confidence: 'low',
  };
}

/**
 * Revise an existing rental draft based on Shraddha's feedback.
 * Reuses the same JSON schema as a fresh draft.
 */
export async function reviseRentalDraft(args: {
  previous: RentalDraftOutput;
  feedback: string;
  images?: Array<{ mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string }>;
  taskId: number;
  who: RoleId;
}): Promise<RentalDraftOutput> {
  const prompt = [
    'You previously produced this rental draft:',
    '```json',
    JSON.stringify(args.previous, null, 2),
    '```',
    `Shraddha's feedback: ${args.feedback}`,
    'Return a revised draft using the SAME JSON schema. Apply the feedback. Keep everything else the same unless the feedback implies otherwise.',
  ].join('\n\n');
  const res = await ask({
    role: args.who,
    task: args.taskId,
    purpose: 'rental_revise',
    system: PERSONAS.anya + voiceNotesBlock(),
    prompt,
    images: args.images,
    maxOutputTokens: 1200,
  });
  if (res.stubbed) {
    return { ...args.previous, description: `[stub revised] ${args.previous.description}`, confidence: 'medium' };
  }
  return validateRentalJson(res.text);
}

export function validateRentalJson(raw: string): RentalDraftOutput {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<RentalDraftOutput>;

  function need<T>(field: string, value: T | undefined): T {
    if (value === undefined || value === null || value === '') {
      throw new Error(`Rental draft missing required field: ${field}`);
    }
    return value;
  }

  const category = need('category', parsed.category);
  if (category !== 'lehenga' && category !== 'jewelry') {
    throw new Error(`Invalid category: ${category}`);
  }
  const priceBand = need('priceBand', parsed.priceBand);
  if (!VALID_PRICE_BANDS.has(priceBand)) {
    throw new Error(`Invalid priceBand: ${priceBand}`);
  }
  const occasions = (parsed.occasions ?? []).filter((o) => VALID_OCCASIONS.has(o));

  return {
    name: need('name', parsed.name),
    slug: need('slug', parsed.slug),
    category,
    occasions: occasions as RentalDraftOutput['occasions'],
    description: need('description', parsed.description),
    sizeNotes: parsed.sizeNotes ?? '',
    depositNote: parsed.depositNote ?? '',
    priceBand: priceBand as RentalDraftOutput['priceBand'],
    altText: need('altText', parsed.altText),
    seoTitle: need('seoTitle', parsed.seoTitle),
    metaDescription: need('metaDescription', parsed.metaDescription),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String) : [],
    confidence: (parsed.confidence as RentalDraftOutput['confidence']) ?? 'medium',
  };
}
