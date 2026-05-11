import { classify, parseSuparvUrl } from '../src/routing/intent';

const cases: Array<{label: string; input: any; expectKind: string}> = [
  // URL parsing
  { label: 'rental URL', input: 'https://www.suparv.in/rentals/golden-yellow-floral-heritage-lehenga', expectKind: '_url_rental' },
  { label: 'blog URL', input: 'https://suparv.in/blog/trending-blouse-designs-every-woman-should-try-in-2026', expectKind: '_url_blog' },
  { label: 'rental URL trailing slash', input: 'https://suparv.in/rentals/midnight-mauve-royal-lehenga/', expectKind: '_url_rental' },
  { label: 'slack-wrapped URL', input: '<https://www.suparv.in/rentals/ice-blue-classic-lehenga>', expectKind: '_url_rental' },
  { label: 'slack-wrapped URL with label', input: '<https://www.suparv.in/blog/foo|click here>', expectKind: '_url_blog' },
  { label: 'unrelated URL', input: 'https://google.com/rentals/foo', expectKind: '_url_null' },
];

let pass = 0, fail = 0;
for (const c of cases) {
  if (c.expectKind.startsWith('_url_')) {
    const expected = c.expectKind.slice(5); // 'rental' | 'blog' | 'null'
    const got = parseSuparvUrl(c.input);
    const ok =
      (expected === 'null' && got === null) ||
      (expected === 'rental' && got?.kind === 'rentalItem') ||
      (expected === 'blog' && got?.kind === 'blogPost');
    if (ok) { pass++; console.log(`✅ ${c.label}: ${JSON.stringify(got)}`); }
    else { fail++; console.log(`❌ ${c.label}: expected ${expected}, got ${JSON.stringify(got)}`); }
  }
}

// Intent classification
const intentCases = [
  { label: 'unpublish + URL', text: 'please unpublish https://www.suparv.in/rentals/golden-yellow-floral-heritage-lehenga', expectKind: 'unpublish_request' },
  { label: 'remove + URL', text: 'remove this https://suparv.in/blog/some-slug', expectKind: 'unpublish_request' },
  { label: 'take down + URL', text: 'take down https://suparv.in/rentals/foo', expectKind: 'unpublish_request' },
  { label: 'bare URL no keyword', text: 'check this out https://suparv.in/rentals/foo', expectKind: 'small_talk' },
  { label: 'unpublish without URL', text: 'unpublish that one', expectKind: 'small_talk' }, // currently falls through to small_talk
  { label: 'confirm word', text: 'confirm', expectKind: 'approval' },
  { label: 'approve word', text: 'approve', expectKind: 'approval' },
  { label: 'blog request', text: 'write a blog about renting lehengas in Varanasi', expectKind: 'blog_request' },
  { label: 'bare publish word', text: 'publish', expectKind: 'blog_publish' },
  { label: 'publish with @-mention', text: '<@U123> publish', expectKind: 'blog_publish' },
  { label: 'publish inside sentence', text: 'looks great, please publish this', expectKind: 'blog_publish' },
];

for (const c of intentCases) {
  const got = classify({ text: c.text, hasFiles: false, fileTypes: [], fromUserId: 'U1', isBot: false });
  const ok = got.kind === c.expectKind;
  if (ok) { pass++; console.log(`✅ intent "${c.label}": ${got.kind}`); }
  else { fail++; console.log(`❌ intent "${c.label}": expected ${c.expectKind}, got ${got.kind}`); }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
