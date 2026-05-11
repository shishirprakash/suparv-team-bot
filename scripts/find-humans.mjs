import fs from 'fs';
const env = fs.readFileSync('/home/labmonkey/.openclaw/secrets/.env.local', 'utf8');
for (const line of env.split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const token = process.env.SLACK_BOT_TOKEN_RICKY;
// Get full user list (cursor-paginated)
let cursor = '';
const all = [];
for (;;) {
  const res = await fetch(`https://slack.com/api/users.list?limit=200${cursor ? '&cursor=' + cursor : ''}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const j = await res.json();
  if (!j.ok) { console.error(j); process.exit(1); }
  all.push(...j.members);
  cursor = j.response_metadata?.next_cursor;
  if (!cursor) break;
}
console.log(`Total users: ${all.length}`);
console.log('---humans (not bots, not deleted)---');
for (const u of all) {
  if (u.deleted || u.is_bot || u.id === 'USLACKBOT') continue;
  console.log(`${u.id}\t${u.name}\t${u.real_name || ''}\t${u.profile?.display_name || ''}`);
}
console.log('---channel members---');
const ch = process.env.SLACK_CHANNEL_SUPARV_TEAM;
const cm = await fetch(`https://slack.com/api/conversations.members?channel=${ch}`, {
  headers: { Authorization: `Bearer ${token}` }
});
const cj = await cm.json();
console.log(JSON.stringify(cj, null, 2));
