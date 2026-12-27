import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { registerConversationRoutes } from './server/conversation';
import { registerExitMapRoutes } from './server/exitMap';
import { registerHelpRoutes } from './server/help';
import { registerHotelRoutes } from './server/hotel';
import { registerClubRoutes } from './server/club';
import { registerClubEyesRoutes } from './server/clubEyes';

const PORT = Number(process.env.PORT || 3000);
const dist = path.resolve(process.cwd(), 'dist');
const built = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(dist, 'index.html'));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  next();
});
app.use(express.json({ limit: '3mb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true }));
registerConversationRoutes(app);
registerExitMapRoutes(app);
registerHelpRoutes(app);
registerHotelRoutes(app);
registerClubRoutes(app);
registerClubEyesRoutes(app);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

if (built) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  app.use((await createServer({ server: { middlewareMode: true }, appType: 'spa' })).middlewares);
}
app.listen(PORT, '0.0.0.0', () => console.log(`SoundHalo is running on port ${PORT}`));
