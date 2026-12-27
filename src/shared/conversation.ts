/** Door conversation: what the visitor said, turned into text the guest can act on. */

export interface HeardSpeech {
  /** False when the clip held no clear speech. The guest is told so, never shown a guess. */
  clear: boolean;
  language: string;
  original: string;
  english: string;
  replies: string[];
}

export const QUICK_REPLIES = [
  'I am deaf. Please wait, I am coming to the door.',
  'Please leave it outside the door. Thank you.',
  'Please write it down or show me on your phone.',
];

export const MAX_REPLY_LENGTH = 200;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Model output is untrusted: keep only the fields we know, at sane lengths. */
export function parseHeardSpeech(raw: string): HeardSpeech {
  const data = JSON.parse(raw) as Record<string, unknown>;
  const original = text(data.original, 600);
  const english = text(data.english, 600);
  const replies = (Array.isArray(data.replies) ? data.replies : [])
    .map((r) => text(r, 120))
    .filter(Boolean)
    .slice(0, 3);
  const clear = data.clear === true && Boolean(original || english);
  return clear
    ? { clear, language: text(data.language, 40) || 'Unknown language', original, english, replies }
    : { clear: false, language: '', original: '', english: '', replies: [] };
}
