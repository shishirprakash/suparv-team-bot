import { createClient } from '@sanity/client';
import fs from 'fs';
const env = fs.readFileSync('/home/labmonkey/.openclaw/secrets/.env.local', 'utf8');
for (const line of env.split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const c = createClient({ projectId: 'hra60dql', dataset: 'production', apiVersion: '2024-08-01', useCdn: false });
console.log('--- New blog by id ---');
const a = await c.getDocument('blog-why-renting-bridal-lehengas-jewelry-smart-trend');
console.log(a ? JSON.stringify({ _id: a._id, _type: a._type, title: a.title, slug: a.slug, publishedAt: a.publishedAt, bodyLen: a.body?.length, firstBlock: a.body?.[0] }, null, 2) : '(null)');
console.log('\n--- All blogs by slug ---');
const all = await c.fetch(`*[_type == "blogPost"]{_id, _type, title, "slug": slug.current, publishedAt}`);
console.log(JSON.stringify(all, null, 2));
