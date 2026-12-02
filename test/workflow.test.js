import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPortfolio, openDatabase } from '../src/server.js';
import { importMatches } from '../src/fixturewatch.js';

async function sandbox(t) {
  const directory = mkdtempSync(join(tmpdir(),'daw-'));
  const extraDatabases = [];
  const server = createPortfolio({directory}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    for (const db of extraDatabases) db.close();
    rmSync(directory,{recursive:true,force:true});
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  function client() {
    let cookie;
    let token;
    async function request(path, data, csrf=token) {
      const headers = cookie ? {Cookie:cookie} : {};
      const response = await fetch(base+path,{
        redirect:'manual', headers, ...(data && {method:'POST',body:new URLSearchParams({...data,csrf})})
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const body = await response.text();
      token = body.match(/name="csrf" value="([^"]+)"/)?.[1] ?? token;
      return {status:response.status,body};
    }
    return {get:request,post:request,async login(path,role) {
      const page = await request(path);
      assert.equal(page.status,200);
      assert.equal((await request(path,{action:'login',role,password:'local-demo'})).status,303);
      return (await request(path)).body;
    }};
  }
  return {client, database() {
    const db = openDatabase('fixturewatch', directory);
    extraDatabases.push(db);
    return db;
  }};
}

test('fixture sync updates provider IDs and rolls back a malformed batch',async t => {
  const {client,database} = await sandbox(t);
  const db = database();
  const sample = JSON.parse(readFileSync(new URL('../src/matches.json',import.meta.url)));
  const match = sample.matches[0];
  match.utcDate = '2026-02-08T20:00:00Z';
  importMatches(db,sample,'sample');
  importMatches(db,sample,'sample');
  assert.equal(db.prepare('SELECT count(*) n FROM matches').get().n,3);
  assert.equal(db.prepare('SELECT starts FROM matches WHERE id=?').get(match.id).starts,'2026-02-08T20:00:00.000Z');
  const oldSync = db.prepare('SELECT last_sync FROM sync_state').get().last_sync;
  assert.throws(()=>importMatches(db,{matches:[{...match,id:999},null]},'sample'),/invalid match/);
  assert.equal(db.prepare('SELECT count(*) n FROM matches').get().n,3);
  assert.equal(db.prepare('SELECT last_sync FROM sync_state').get().last_sync,oldSync);
  const user = client();
  await user.login('/fixturewatch','supporter');
  assert.equal((await user.post('/fixturewatch',{action:'follow',id:1})).status,303);
  const page = await user.get('/fixturewatch?show=following');
  assert.match(page.body,/Northbridge FC vs Port Albion/);
  assert.doesNotMatch(page.body,/Port Albion vs Eastfield Athletic/);
});

test('dashboard identifies the active filter and serves its stylesheet', async t => {
  const {client} = await sandbox(t);
  const supporter = client();
  assert.equal((await supporter.get('/')).status, 302);
  assert.equal((await supporter.get('/style.css')).status, 200);
  await supporter.login('/fixturewatch', 'supporter');
  const results = await supporter.get('/fixturewatch?show=results');
  assert.match(results.body, /href="\?show=results" aria-current="page"/);
  assert.match(results.body, /Northbridge FC vs Port Albion/);
  assert.doesNotMatch(results.body, /Port Albion vs Eastfield Athletic/);
});
