import type { Express } from 'express';
import { cleanPlan, helpMessage } from '../src/shared/safety';

const PER_10_MIN = 5;

/** Sends one help message to the single contact set on this server. It never calls 112 by itself. */
export function registerHelpRoutes(app: Express): void {
  const hits = new Map<string, { n: number; reset: number }>();
  app.post('/api/help', async (req, res) => {
    const token = process.env.HELP_TELEGRAM_BOT_TOKEN?.trim();
    const chat = process.env.HELP_TELEGRAM_CHAT_ID?.trim();
    if (!token || !chat) {
      res.status(503).json({ sent: false });
      return;
    }
    const now = Date.now();
    const id = req.ip ?? 'unknown';
    const h = hits.get(id);
    if (!h || h.reset < now) {
      if (hits.size > 5000) hits.clear();
      hits.set(id, { n: 1, reset: now + 600_000 });
    } else if (++h.n > PER_10_MIN) {
      res.status(429).json({ sent: false });
      return;
    }
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: helpMessage(cleanPlan(req.body)) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) throw new Error(`status ${r.status}`);
      res.json({ sent: true });
    } catch (e) {
      // The address holds the token, so only the short reason is logged.
      console.error('Help message failed:', e instanceof Error ? e.name : 'unknown');
      res.status(502).json({ sent: false });
    }
  });
}
