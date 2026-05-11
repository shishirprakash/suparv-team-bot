import { createClient } from '@sanity/client';
import fs from 'fs';
const env = fs.readFileSync('/home/labmonkey/.openclaw/secrets/.env.local', 'utf8');
for (const line of env.split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const c = createClient({ projectId: 'hra60dql', dataset: 'production', apiVersion: '2024-08-01', token: process.env.SANITY_WRITE_TOKEN, useCdn: false });
const res = await c.patch('f97f188a-fcb3-4158-836d-35c8bfaa9e5f').set({ published: false, publishedAt: null }).commit();
console.log('reverted:', { _id: res._id, published: res.published, publishedAt: res.publishedAt });
