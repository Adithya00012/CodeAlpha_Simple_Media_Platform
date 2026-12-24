import { mkdirSync, writeFileSync } from 'node:fs';
import { get, run } from './db.js';

export default function seed(hash) {
  if (get('SELECT 1 FROM users')) return;
  mkdirSync('public/img', { recursive: true });
  const users = [['aarav', 'Aarav Sharma', 'Weekend trekker'], ['diya', 'Diya Nair', 'Home baker'],
    ['kabir', 'Kabir Khan', 'Street photography'], ['meera', 'Meera Iyer', 'Books and filter coffee'],
    ['rohan', 'Rohan Das', 'Gully cricket captain'], ['sana', 'Sana Sheikh', 'Plants everywhere']];
  const ids = users.map(([u, n, b]) => run('INSERT INTO users(username,password,name,bio) VALUES(?,?,?,?)', u, hash('password123'), n, b).lastInsertRowid);
  const posts = [[0, '⛰️', 150, 'Sunrise from the top was worth the 4 am alarm #trek'], [1, '🍰', 330, 'First cheesecake that did not crack #baking'],
    [2, '🌆', 260, 'Golden hour in the old city #photography'], [3, '☕', 25, 'One more chapter, one more cup #books'],
    [4, '🏏', 100, 'Last ball six. Ask anyone. #cricket'], [5, '🪴', 130, 'The monstera has a new leaf #plants'],
    [0, '🏕️', 200, 'Camp under a very loud sky of crickets #trek'], [1, '🍪', 30, 'Butter cookies, gone in ten minutes #baking'],
    [2, '🚲', 220, 'Waited twenty minutes for this frame #photography']];
  posts.forEach(([who, icon, hue, body], i) => {
    writeFileSync(`public/img/${i}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${hue},80%,70%)"/><stop offset="1" stop-color="hsl(${hue + 60},70%,40%)"/></linearGradient><rect width="100" height="100" fill="url(#g)"/><text x="50" y="64" font-size="40" text-anchor="middle">${icon}</text></svg>`);
    const id = run('INSERT INTO posts(user_id,body,image) VALUES(?,?,?)', ids[who], body, `/img/${i}.svg`).lastInsertRowid;
    ids.filter((_, n) => (n + i) % 3 && n !== who).forEach(u => run('INSERT INTO likes VALUES(?,?)', id, u));
    run('INSERT INTO comments(post_id,user_id,body) VALUES(?,?,?)', id, ids[(who + 1) % 6], ['Love this!', 'So good 🔥', 'Take me next time'][i % 3]);
  });
  ids.forEach((a, i) => [1, 2, 3].forEach(k => run('INSERT INTO followers VALUES(?,?)', a, ids[(i + k) % 6])));
}
