/**
 * Mira's image inspection. Returns a short structured assessment.
 */
import { ask } from '../models/anthropic';
import { PERSONAS } from '../routing/personas';

export interface ImageAssessment {
  subject: string;
  colors: string[];
  framing: string;
  lighting: string;
  improvements: string[];
  altText: string;
  goodEnoughToShip: boolean;
  notes: string;
}

const SYSTEM = PERSONAS.mira + `\n\nReturn JSON with keys: subject, colors (array), framing, lighting, improvements (array), altText, goodEnoughToShip (boolean), notes.`;

export async function assessImage(args: {
  image: { mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string };
  notes?: string;
  taskId: number;
}): Promise<ImageAssessment> {
  const res = await ask({
    role: 'mira',
    task: args.taskId,
    purpose: 'image_assessment',
    system: SYSTEM,
    prompt: args.notes ? `Notes from Shraddha: ${args.notes}\nAssess the image.` : 'Assess the image.',
    images: [args.image],
    maxOutputTokens: 600,
  });

  if (res.stubbed) {
    return {
      subject: 'unknown (dry-run)',
      colors: [],
      framing: 'n/a',
      lighting: 'n/a',
      improvements: [],
      altText: 'Stub alt text — image not analysed (dry-run).',
      goodEnoughToShip: true,
      notes: '(dry-run) Mira did not call the model. Enable SUPARV_DRY_RUN=0 to get a real assessment.',
    };
  }

  const cleaned = res.text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<ImageAssessment>;
  return {
    subject: String(parsed.subject ?? 'unknown'),
    colors: Array.isArray(parsed.colors) ? parsed.colors.map(String) : [],
    framing: String(parsed.framing ?? ''),
    lighting: String(parsed.lighting ?? ''),
    improvements: Array.isArray(parsed.improvements) ? parsed.improvements.map(String) : [],
    altText: String(parsed.altText ?? ''),
    goodEnoughToShip: Boolean(parsed.goodEnoughToShip ?? true),
    notes: String(parsed.notes ?? ''),
  };
}
