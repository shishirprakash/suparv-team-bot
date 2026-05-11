import { createClient } from '@sanity/client';
import fs from 'fs';
const env = fs.readFileSync('/home/labmonkey/.openclaw/secrets/.env.local', 'utf8');
for (const line of env.split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const c = createClient({ projectId: 'hra60dql', dataset: 'production', apiVersion: '2024-08-01', useCdn: false });
const doc = await c.getDocument('blog-why-renting-bridal-lehengas-jewelry-smart-trend');
console.log('NEW BLOG DOC:');
console.log(JSON.stringify(doc, null, 2));
console.log('\n---existing working blog for comparison---');
const ref = await c.getDocument('3f1dec0f-8dd4-4369-a1c2-0ed98aca60ce');
console.log(JSON.stringify(ref, null, 2).slice(0, 2500));
