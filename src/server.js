import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { card, field, form, esc, Problem, requireThat } from './ui.js';


import * as fixturewatch from './fixturewatch.js';


const apps = new Map(Object.entries({fixturewatch}));
const css = readFileSync(new URL('../public/styles.css', import.meta.url));
const random = () => randomBytes(32).toString('hex');
const digest = value => createHash('sha256').update(value).digest();
const equal = (a,b) => timingSafeEqual(digest(a),digest(b));
const expiry = 4 * 60 * 60 * 1000;
const appPath = key => '/' + key;

export function openDatabase(key, directory) {
  mkdirSync(directory,{recursive:true});
  const db = new DatabaseSync(join(directory,key + '.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE;');
  try {
    if (!db.prepare('PRAGMA user_version').get().user_version) {
      db.exec(apps.get(key).schema);
      db.exec('PRAGMA user_version=1;');
    }
    db.exec('COMMIT');
    apps.get(key).seed?.(db);
    return db;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
    throw error;
  }
}

function page(title, body, nav) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(title)} · Football dashboard</title><link rel="stylesheet" href="/style.css">
  <body><a class="skip" href="#main">Skip to content</a>
  <header class="topbar"><div class="shell header-inner"><a class="brand" href="/fixturewatch"><span aria-hidden="true">FW</span>FixtureWatch</a><nav aria-label="Account">${nav}</nav></div></header>
  <main class="shell" id="main"><h1>${esc(title)}</h1>${body}</main></body></html>`;
}
async function readForm(request) {
  requireThat(request.headers['content-type']?.split(';')[0] === 'application/x-www-form-urlencoded',
    'Unsupported form data.',415);
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    requireThat(size <= 8192,'Form is too large.',413);
    chunks.push(chunk);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
}
export function createPortfolio({directory='data', secure=false, demo=true}={}) {
  const dbs = new Map([...apps.keys()].map(key => [key,openDatabase(key,directory)]));
  const sessions = new Map();
  const passwords = new Map();
  for (const [key, app] of apps) {
    for (const role of app.roles) {
      const variable = `PASSWORD_${key.toUpperCase()}_${role.toUpperCase()}`;
      const password = demo ? 'local-demo' : process.env[variable];
      if (!password || (!demo && password.length < 16)) throw new Error(`Set ${variable} to at least 16 characters.`);
      passwords.set(key + ':' + role,password);
    }
  }
  const server = createServer(async (request,response) => {
    const url = new URL(request.url,'http://localhost');
    const key = url.pathname.slice(1);
    const app = apps.get(key);
    const db = dbs.get(key);
    const send = (status,body,type='text/html; charset=utf-8') => {
      response.writeHead(status,{'Content-Type':type,'X-Content-Type-Options':'nosniff',
        'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"});
      response.end(body);
    };
    let sid = request.headers.cookie?.match(/(?:^|;\s*)fixturewatch_sid=([0-9a-f]{64})(?:;|$)/)?.[1];
    let session = sessions.get(sid);
    if (session?.expires <= Date.now()) {
      sessions.delete(sid);
      session = undefined;
    }
    function freshSession(roles={}) {
      for (const [id,item] of sessions) if (item.expires <= Date.now()) sessions.delete(id);
      if (sessions.size >= 2000) sessions.delete(sessions.keys().next().value);
      sessions.delete(sid);
      sid = random();
      session = {token:random(),roles,expires:Date.now()+expiry};
      sessions.set(sid,session);
      response.setHeader('Set-Cookie',`fixturewatch_sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${expiry/1000}${secure ? '; Secure' : ''}`);
    }
    function render(message='',status=200, includeApp=true) {
      const notice = message ? `<p role="status" class="notice">${esc(message)}</p>` : '';
      const role = session?.roles[key];
      const login = app.roles.map(account => card('Supporter sign-in',form(session.token,'login',
        `<input type="hidden" name="role" value="${account}">`+field('password','Password','password'),'Sign in')));
      const body = role
        ? (includeApp ? app.view(db,role,session.token,url.searchParams) : `<p><a href="${appPath(key)}">Return to dashboard</a></p>`)
        : (demo ? '<p>Use <code>local-demo</code> for a sample account.</p>' : '') + `<div class="login">${login.join('')}</div>`;
      const nav = role ? `<span>${esc(role)}</span>${form(session.token,'logout','','Sign out')}` : '';
      send(status,page(role ? 'Fixtures and results' : app.title,`<p class="muted">${esc(app.pitch)}</p>`+notice+body,nav));
    }
    try {
      if (request.method === 'GET' && url.pathname === '/style.css') return send(200,css,'text/css; charset=utf-8');
      if (request.method === 'GET' && url.pathname === '/') {
        return response.writeHead(302, { Location: '/fixturewatch' }).end();
      }
      if (!app) return send(404,page('Page not found','<a href="/">Back to FixtureWatch</a>',''));
      if (!session && request.method === 'GET') freshSession();
      if (request.method === 'GET') {
        const notice = session.notice;
        delete session.notice;
        return render(notice);
      }
      requireThat(request.method === 'POST','Method not allowed.',405);
      const data = await readForm(request);
      requireThat(session && typeof data.csrf === 'string' && equal(session.token,data.csrf),'Refresh the page and try again.',403);
      if (data.action === 'login') {
        const password = passwords.get(key + ':' + data.role);
        requireThat(password && typeof data.password === 'string' && equal(password,data.password),
          'Incorrect password.',401);
        freshSession({...session.roles,[key]:data.role});
      } else if (data.action === 'logout') {
        const remaining = {...session.roles};
        delete remaining[key];
        freshSession(remaining);
      } else {
        const role = session.roles[key];
        requireThat(role,'Sign in to continue.',403);
        session.notice = await app.act(db,role,data);
      }
      response.writeHead(303,{Location:data.action === 'logout' || data.action === 'login'
        ? appPath(key) : url.pathname+url.search});
      response.end();
    } catch (error) {
      const conflict = error.code === 'ERR_SQLITE_ERROR' && (error.errcode & 255) === 19;
      const message = error instanceof Problem ? error.message
        : conflict ? 'This record already exists or is still referenced.' : 'Unexpected error.';
      const status = error instanceof Problem ? error.status : conflict ? 409 : 500;
      if (status === 500) console.error(error);
      if (!app || !session) return send(status,page('Request failed',`<p>${esc(message)}</p>`,''));
      render(message,status,false);
    }
  });
  server.on('close',()=> { for (const db of dbs.values()) db.close(); });
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const directory = process.env.DATA_DIR ?? 'data';
  if (process.argv[2] === 'sync-fixtures') {
    const db = openDatabase('fixturewatch',directory);
    try {
      await fixturewatch.sync(db);
      console.log('Fixture sync complete.');
    } finally {
      db.close();
    }
  } else {
    const demo = process.env.PORTFOLIO_MODE !== 'private';
    const host = process.env.HOST ?? '127.0.0.1';
    const port = Number(process.env.PORT ?? 3000);
    if (demo && host !== '127.0.0.1') throw new Error('Demo accounts may only listen on 127.0.0.1.');
    createPortfolio({directory,demo,secure:!demo}).listen(port,host,()=>console.log(`Listening on ${host}:${port}`));
  }
}
