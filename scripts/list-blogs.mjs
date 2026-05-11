import { createClient } from '@sanity/client';
import fs from 'fs';
const env = fs.readFileSync('/home/labmonkey/.openclaw/secrets/.env.local', 'utf8');
for (const line of env.split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const c = createClient({ projectId: 'hra60dql', dataset: 'production', apiVersion: '2024-08-01', useCdn: false });
const all = await c.fetch(`*[_type == "blogPost"]{_id, title, "slug": slug.current, published, publishedAt} | order(publishedAt desc)`);
console.log(JSON.stringify(all, null, 2));
