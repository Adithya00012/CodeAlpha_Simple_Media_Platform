import express from 'express';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { all, get, run } from './db.js';
import seed from './seed.js';

const app = express();
app.use(express.json({ limit: '2mb' }), express.static('public'));

const fail = (res, msg, code = 400) => res.status(code).json({ error: msg });
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const hash = (pw, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
const verify = (pw, stored) => timingSafeEqual(Buffer.from(hash(pw, stored.split(':')[0])), Buffer.from(stored));
seed(hash);
const token = req => req.headers.cookie?.match(/(?:^|; )sid=([a-f0-9]+)/)?.[1] ?? '';
const notify = (to, from, type, postId = null) => {
  if (to !== from) run('INSERT INTO notifications(user_id,actor_id,type,post_id) VALUES(?,?,?,?)', to, from, type, postId);
};
function login(res, id) {
  const t = randomBytes(32).toString('hex');
  run('INSERT INTO sessions VALUES(?,?)', t, id);
  res.cookie('sid', t, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 6048e5 });
  res.json({ ok: true });
}

app.post('/api/register', (req, res) => {
  const b = req.body ?? {};
  const username = text(b.username, 20).toLowerCase(), password = String(b.password ?? '');
  if (!/^\w{3,20}$/.test(username)) return fail(res, 'Username needs 3–20 letters, numbers or _');
  if (password.length < 8) return fail(res, 'Password needs at least 8 characters');
  if (get('SELECT 1 FROM users WHERE username=?', username)) return fail(res, 'That username is taken', 409);
  const r = run('INSERT INTO users(username,password,name) VALUES(?,?,?)', username, hash(password), text(b.name, 40) || username);
  login(res, r.lastInsertRowid);
});
app.post('/api/login', (req, res) => {
  const u = get('SELECT * FROM users WHERE username=?', text(req.body?.username, 20).toLowerCase());
  if (!u || !verify(String(req.body.password ?? ''), u.password)) return fail(res, 'Wrong username or password', 401);
  login(res, u.id);
});

app.use('/api', (req, res, next) => {
  req.me = get('SELECT u.id,u.username,u.name,u.bio FROM sessions s JOIN users u ON u.id=s.user_id WHERE token=?', token(req));
  req.me ? next() : fail(res, 'Log in to continue', 401);
});
app.post('/api/logout', (req, res) => { run('DELETE FROM sessions WHERE token=?', token(req)); res.clearCookie('sid').json({ ok: true }); });
app.get('/api/me', (req, res) => res.json({ ...req.me, unread: get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND seen=0', req.me.id).n }));
app.put('/api/me', (req, res) => {
  run('UPDATE users SET name=?, bio=? WHERE id=?', text(req.body?.name, 40) || req.me.username, text(req.body?.bio, 160), req.me.id);
  res.json({ ok: true });
});

// ?feed=following | ?user=name | ?q=word | ?before=postId
app.get('/api/posts', (req, res) => {
  const { feed, user, q, before, id } = req.query, where = ['1=1'], args = [req.me.id];
  if (feed === 'following') { where.push('(p.user_id=? OR p.user_id IN (SELECT followed_id FROM followers WHERE follower_id=?))'); args.push(req.me.id, req.me.id); }
  if (user) { where.push('u.username=?'); args.push(String(user)); }
  if (q) { where.push('p.body LIKE ?'); args.push(`%${q}%`); }
  if (id) { where.push('p.id=?'); args.push(Number(id) || 0); }
  if (before) { where.push('p.id<?'); args.push(Number(before) || 0); }
  res.json(all(`SELECT p.*, u.username, u.name,
    (SELECT COUNT(*) FROM likes WHERE post_id=p.id) likes,
    (SELECT COUNT(*) FROM comments WHERE post_id=p.id) comments,
    EXISTS(SELECT 1 FROM likes WHERE post_id=p.id AND user_id=?) liked
    FROM posts p JOIN users u ON u.id=p.user_id WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT 10`, ...args));
});
app.post('/api/posts', (req, res) => {
  const body = text(req.body?.body, 500), image = String(req.body?.image ?? '');
  if (!body) return fail(res, 'Write something first');
  if (image.length > 1.5e6 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)) return fail(res, 'Choose a smaller photo');
  run('INSERT INTO posts(user_id,body,image) VALUES(?,?,?)', req.me.id, body, image);
  res.status(201).json({ ok: true });
});
app.delete('/api/posts/:id', (req, res) => {
  const r = run('DELETE FROM posts WHERE id=? AND user_id=?', req.params.id, req.me.id);
  r.changes ? res.json({ ok: true }) : fail(res, 'Post not found', 404);
});

const findPost = (req, res, next) => (req.post = get('SELECT * FROM posts WHERE id=?', req.params.id)) ? next() : fail(res, 'Post not found', 404);
app.post('/api/posts/:id/like', findPost, (req, res) => {
  const { id, user_id } = req.post, me = req.me.id;
  const removed = run('DELETE FROM likes WHERE post_id=? AND user_id=?', id, me).changes;
  if (removed) run("DELETE FROM notifications WHERE type='like' AND actor_id=? AND post_id=?", me, id);
  else { run('INSERT INTO likes VALUES(?,?)', id, me); notify(user_id, me, 'like', id); }
  res.json({ liked: !removed, likes: get('SELECT COUNT(*) n FROM likes WHERE post_id=?', id).n });
});
app.get('/api/posts/:id/comments', (req, res) => res.json(all('SELECT c.*,u.username FROM comments c JOIN users u ON u.id=c.user_id WHERE post_id=? ORDER BY c.id', req.params.id)));
app.post('/api/posts/:id/comments', findPost, (req, res) => {
  const body = text(req.body?.body, 300);
  if (!body) return fail(res, 'Write a comment first');
  run('INSERT INTO comments(post_id,user_id,body) VALUES(?,?,?)', req.post.id, req.me.id, body);
  notify(req.post.user_id, req.me.id, 'comment', req.post.id);
  res.status(201).json({ ok: true });
});
app.delete('/api/comments/:id', (req, res) => { run('DELETE FROM comments WHERE id=? AND user_id=?', req.params.id, req.me.id); res.json({ ok: true }); });

const profile = `SELECT u.id,u.username,u.name,u.bio,
  (SELECT COUNT(*) FROM posts WHERE user_id=u.id) posts,
  (SELECT COUNT(*) FROM followers WHERE followed_id=u.id) followers,
  (SELECT COUNT(*) FROM followers WHERE follower_id=u.id) following,
  EXISTS(SELECT 1 FROM followers WHERE follower_id=? AND followed_id=u.id) isFollowing FROM users u`;
app.get('/api/users', (req, res) => {
  const q = `%${text(req.query.q, 20)}%`;
  res.json(all(`${profile} WHERE u.id!=? AND (username LIKE ? OR name LIKE ?) ORDER BY followers DESC LIMIT 20`, req.me.id, req.me.id, q, q));
});
app.get('/api/users/:name', (req, res) => {
  const u = get(`${profile} WHERE username=?`, req.me.id, req.params.name);
  u ? res.json(u) : fail(res, 'User not found', 404);
});
app.post('/api/users/:name/follow', (req, res) => {
  const u = get('SELECT id FROM users WHERE username=?', req.params.name), me = req.me.id;
  if (!u || u.id === me) return fail(res, 'You can’t follow this account');
  if (run('DELETE FROM followers WHERE follower_id=? AND followed_id=?', me, u.id).changes)
    run("DELETE FROM notifications WHERE type='follow' AND actor_id=? AND user_id=?", me, u.id);
  else { run('INSERT INTO followers VALUES(?,?)', me, u.id); notify(u.id, me, 'follow'); }
  res.json({ ok: true });
});
app.get('/api/notifications', (req, res) => {
  res.json(all('SELECT n.type,n.seen,u.username,p.body FROM notifications n JOIN users u ON u.id=n.actor_id LEFT JOIN posts p ON p.id=n.post_id WHERE n.user_id=? ORDER BY n.id DESC LIMIT 30', req.me.id));
  run('UPDATE notifications SET seen=1 WHERE user_id=?', req.me.id);
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Jhalak running at http://localhost:${port}`));
