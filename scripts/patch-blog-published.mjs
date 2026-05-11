import { createClient } from '@sanity/client';
import fs from 'fs';
const env = fs.readFileSync('/home/labmonkey/.openclaw/secrets/.env.local', 'utf8');
for (const line of env.split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const c = createClient({ projectId: 'hra60dql', dataset: 'production', apiVersion: '2024-08-01', token: process.env.SANITY_WRITE_TOKEN, useCdn: false });
const id = process.argv[2];
if (!id) { console.error('usage: node patch-blog-published.mjs <docId>'); process.exit(1); }
const res = await c.patch(id).set({ published: true, publishedAt: new Date().toISOString() }).commit();
console.log('patched:', { _id: res._id, published: res.published, publishedAt: res.publishedAt, title: res.title, slug: res.slug });
