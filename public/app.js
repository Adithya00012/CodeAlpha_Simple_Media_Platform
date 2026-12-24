const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let me;
const toast = m => { $('#toast').textContent = m; setTimeout(() => $('#toast').textContent = '', 3000); };
async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) { toast(data.error); throw new Error(data.error); }
  return data;
}
const avatar = u => `<span class="av" style="--h:${[...u.username].reduce((n, c) => n + c.charCodeAt(0) * 7, 0) % 360}">${esc(u.username[0].toUpperCase())}</span>`;
const person = u => `<a class="who" href="#/u/${esc(u.username)}">${avatar(u)}<b>${esc(u.username)}</b></a>`;
const rich = s => esc(s).replace(/(^|\s)#(\w+)/g, '$1<a href="#/tag/$2">#$2</a>');
const followBtn = u => `<button data-act="follow" data-id="${esc(u.username)}" class="${u.isFollowing ? '' : 'main'}">${u.isFollowing ? 'Unfollow' : 'Follow'}</button>`;
const postHTML = p => `<article class="card post" data-post="${p.id}">
  <div class="row head">${person(p)}${p.user_id === me.id ? '<button data-act="del">Delete</button>' : ''}</div>
  ${p.image ? `<img class="photo" src="${esc(p.image)}" alt="Photo by ${esc(p.username)}" loading="lazy">` : ''}
  <div class="row"><button data-act="like" aria-label="Like" class="${p.liked ? 'on' : ''}">♥ ${p.likes}</button><button data-act="comments" aria-label="Comments">💬 ${p.comments}</button></div>
  <p class="body"><b>${esc(p.username)}</b> ${rich(p.body)}</p>
  <small>${new Date(p.created.replace(' ', 'T') + 'Z').toLocaleDateString()}</small><div class="thread"></div></article>`;
const tile = p => `<a class="tile" href="#/p/${p.id}">${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.body)}">` : esc(p.body.slice(0, 60))}</a>`;
async function square(file) {
  const img = await createImageBitmap(file), side = Math.min(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = c.height = Math.min(side, 1080);
  c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

async function loadPosts(query, before) {
  const posts = await api(`/posts?${query}${before ? '&before=' + before : ''}`);
  const list = $('#list');
  list.insertAdjacentHTML('beforeend', posts.map(list.classList.contains('grid') ? tile : postHTML).join('') || (before ? '' : '<p>No posts yet. Write one, or find people to follow.</p>'));
  if (posts.length === 10) {
    const b = document.createElement('button');
    b.textContent = 'Load more';
    b.onclick = () => { b.remove(); loadPosts(query, posts.at(-1).id); };
    list.append(b);
  }
}
async function thread(card) {
  const id = card.dataset.post, list = await api(`/posts/${id}/comments`);
  card.querySelector('[data-act=comments]').textContent = `💬 ${list.length}`;
  card.querySelector('.thread').innerHTML = list.map(c => `<p class="body"><a href="#/u/${esc(c.username)}">${esc(c.username)}</a> ${esc(c.body)}
    ${c.user_id === me.id ? `<button data-act="delc" data-id="${c.id}">Delete</button>` : ''}</p>`).join('') +
    '<form data-form="comment"><input name="body" placeholder="Add a comment" maxlength="300" required><button>Comment</button></form>';
}

function authPage() {
  $('#nav').innerHTML = '';
  $('#main').innerHTML = `<form class="card" data-form="auth"><h2>Join the conversation</h2>
    <input name="username" placeholder="Username" required autocomplete="username">
    <input name="name" placeholder="Display name (for new accounts)">
    <input name="password" type="password" placeholder="Password (8+ characters)" required autocomplete="current-password">
    <button class="main" value="login">Log in</button> <button value="register">Create account</button></form>`;
}
async function route() {
  try {
    const r = await fetch('/api/me');
    if (!r.ok) return authPage();
    me = await r.json();
    const [, page = '', arg = ''] = location.hash.split('/');
    $('#nav').innerHTML = [['', '🏠', 'Home'], ['explore', '🔍', 'Explore'], ['new', '➕', 'New post'], ['people', '👥', 'People'], ['alerts', '♡', 'Alerts'], ['u/' + me.username, '👤', 'Profile']]
      .map(([to, icon, label]) => `<a href="#/${esc(to)}" title="${label}" aria-label="${label}">${icon}${to === 'alerts' && me.unread ? `<sup>${me.unread}</sup>` : ''}</a>`).join('') + '<button data-act="logout">Log out</button>';
    const main = $('#main');
    if (page === 'people') {
      main.innerHTML = '<form data-form="search"><input name="q" placeholder="Search people, then press Enter"></form><div id="list"></div>';
      return people('');
    }
    if (page === 'alerts') {
      const verb = { like: 'liked your post', comment: 'commented on your post', follow: 'followed you' };
      const list = await api('/notifications');
      main.innerHTML = list.map(n => `<p class="card">${n.seen ? '' : '● '}<a href="#/u/${esc(n.username)}">${esc(n.username)}</a> ${verb[n.type]} <small>${esc(n.body?.slice(0, 60))}</small></p>`).join('') || '<p>Likes, comments and new followers show up here.</p>';
      return;
    }
    if (page === 'new') {
      main.innerHTML = `<form class="card" data-form="post"><h2>New post</h2><input name="photo" type="file" accept="image/*" required>
        <textarea name="body" rows="3" maxlength="500" placeholder="Write a caption. Use #tags" required></textarea><button class="main">Share</button></form>`;
      return;
    }
    let query = 'feed=following', top = '';
    if (!page) {
      const users = await api('/users?q=');
      top = `<div class="card strip">${users.map(person).join('')}</div>`;
    }
    if (page === 'p') { query = 'id=' + encodeURIComponent(arg); }
    if (page === 'explore') query = '';
    if (page === 'tag') { query = 'q=' + encodeURIComponent('#' + arg); top = `<h2>#${esc(arg)}</h2>`; }
    if (page === 'u') {
      const u = await api('/users/' + encodeURIComponent(arg));
      query = 'user=' + encodeURIComponent(u.username);
      top = `<section class="card">${person(u)}<p>@${esc(u.username)}</p><p class="body">${esc(u.bio)}</p>
        <p>${u.posts} posts, ${u.followers} followers, ${u.following} following</p>${u.id === me.id
        ? `<details><summary>Edit profile</summary><form data-form="profile"><input name="name" value="${esc(u.name)}" maxlength="40"><textarea name="bio" maxlength="160" placeholder="Bio">${esc(u.bio)}</textarea><button class="main">Save profile</button></form></details>`
        : followBtn(u)}</section>`;
    }
    main.innerHTML = top + `<div id="list" class="${page === 'u' || page === 'explore' ? 'grid' : ''}"></div>`;
    await loadPosts(query);
  } catch (e) { console.error(e); }
}
async function people(q) {
  const users = await api('/users?q=' + encodeURIComponent(q));
  $('#list').innerHTML = users.map(u => `<div class="card row">${person(u)}<span>${u.followers} followers</span>${followBtn(u)}</div>`).join('') || '<p>No one found. Try another name.</p>';
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const card = b.closest('[data-post]'), id = card?.dataset.post, act = b.dataset.act;
  if (act === 'like') {
    const r = await api(`/posts/${id}/like`, 'POST');
    b.textContent = `♥ ${r.likes}`; b.classList.toggle('on', r.liked);
  }
  if (act === 'comments') thread(card);
  if (act === 'delc') { await api('/comments/' + b.dataset.id, 'DELETE'); thread(card); }
  if (act === 'del') {
    if (!confirm('Delete this post?')) return;
    await api('/posts/' + id, 'DELETE'); card.remove();
  }
  if (act === 'follow') { await api(`/users/${b.dataset.id}/follow`, 'POST'); route(); }
  if (act === 'logout') { await api('/logout', 'POST'); location.hash = ''; route(); }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, data = Object.fromEntries(new FormData(f)), kind = f.dataset.form;
  if (kind === 'search') return people(data.q);
  if (kind === 'auth') await api('/' + (e.submitter?.value || 'login'), 'POST', data);
  if (kind === 'post') {
    await api('/posts', 'POST', { body: data.body, image: await square(data.photo) });
    location.hash = '#/';
    return;
  }
  if (kind === 'profile') await api('/me', 'PUT', data);
  if (kind === 'comment') {
    const card = f.closest('[data-post]');
    await api(`/posts/${card.dataset.post}/comments`, 'POST', data);
    return thread(card);
  }
  route();
});
document.addEventListener('dblclick', e => {
  const like = e.target.matches('.photo') && e.target.closest('article').querySelector('[data-act=like]');
  if (like && !like.classList.contains('on')) like.click();
});
addEventListener('hashchange', route);
route();
