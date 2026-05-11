import { createClient } from '@sanity/client';
import fs from 'fs';
const env = fs.readFileSync('/home/labmonkey/.openclaw/secrets/.env.local', 'utf8');
for (const line of env.split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const c = createClient({
  projectId: process.env.SANITY_PROJECT_ID || 'hra60dql',
  dataset: process.env.SANITY_DATASET || 'production',
  apiVersion: '2024-08-01',
  useCdn: false,
});
const types = await c.fetch(`array::unique(*[]._type)`);
console.log('TYPES:', types);
const rentals = await c.fetch(`*[_type == "rentalItem"]{_id, name, "slug": slug.current, category} | order(_id)`);
console.log('RENTALS:', JSON.stringify(rentals, null, 2));
const blogs = await c.fetch(`*[_type == "blogPost"]{_id, title, "slug": slug.current} | order(_id)`);
console.log('BLOGS:', JSON.stringify(blogs, null, 2));
const drafts = await c.fetch(`*[_id in path("drafts.**")]{_id, _type, title, name, "slug": slug.current}`);
console.log('DRAFTS:', JSON.stringify(drafts, null, 2));
