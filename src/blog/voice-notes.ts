import fs from 'node:fs';
import path from 'node:path';
import { log } from '../services/logger';

const NOTES_FILE = path.join(__dirname, '../../ledger/voice-notes.md');

/**
 * Persistent style notes from Shraddha. Loaded into Anya's (and Mira's, Dev's)
 * system prompt so the team gradually learns her preferences without her
 * having to repeat them. Append-only — append is via `addVoiceNote()`.
 */
export function loadVoiceNotes(): string {
  if (!fs.existsSync(NOTES_FILE)) {
    return '';
  }
  return fs.readFileSync(NOTES_FILE, 'utf-8').trim();
}

export function addVoiceNote(text: string, by: 'shraddha' | 'shishir' = 'shraddha'): void {
  const dir = path.dirname(NOTES_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString();
  const line = `- (${stamp} · ${by}) ${text.trim()}\n`;
  if (!fs.existsSync(NOTES_FILE)) {
    fs.writeFileSync(NOTES_FILE, `# Shraddha's voice notes\n\nPersistent style preferences. Auto-loaded into Anya/Mira/Dev system prompts.\n\n`);
  }
  fs.appendFileSync(NOTES_FILE, line);
  log.info('system', `voice-note added: ${text.slice(0, 60)}`);
}

/** Block to inject at the top of any specialist's system prompt. */
export function voiceNotesBlock(): string {
  const body = loadVoiceNotes();
  if (!body) return '';
  return `\n\nShraddha's persistent preferences (apply unless contradicted by this turn):\n${body}\n`;
}
