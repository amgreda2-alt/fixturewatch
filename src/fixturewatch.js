import { readFileSync } from 'node:fs';
import { card, row, hidden, form, empty, grid, esc, requireThat, number } from './ui.js';

export const title = 'FixtureWatch';
export const pitch = 'Follow football clubs and check fixtures and results from one dashboard.';
export const roles = ['supporter'];
export const schema = `
CREATE TABLE teams(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE matches(id INTEGER PRIMARY KEY, starts TEXT NOT NULL, status TEXT NOT NULL,
  home INTEGER NOT NULL REFERENCES teams(id), away INTEGER NOT NULL REFERENCES teams(id),
  home_score INTEGER, away_score INTEGER);
CREATE TABLE follows(supporter TEXT NOT NULL, team INTEGER NOT NULL REFERENCES teams(id),
  PRIMARY KEY(supporter,team));
CREATE TABLE sync_state(id INTEGER PRIMARY KEY CHECK(id=1), last_sync TEXT NOT NULL, source TEXT NOT NULL);
`;
const sample = JSON.parse(readFileSync(new URL('./matches.json',import.meta.url),'utf8'));

export function importMatches(db, payload, source) {
  requireThat(Array.isArray(payload?.matches), 'The feed returned an invalid match list.', 502);
  const team = db.prepare(`INSERT INTO teams VALUES(?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name`);
  const match = db.prepare(`INSERT INTO matches VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    starts=excluded.starts,status=excluded.status,home=excluded.home,away=excluded.away,
    home_score=excluded.home_score,away_score=excluded.away_score`);
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const item of payload.matches) {
      const starts = new Date(item?.utcDate);
      const participants = [item?.homeTeam,item?.awayTeam];
      requireThat(item && Number.isSafeInteger(item.id) && item.id > 0
        && typeof item.utcDate === 'string' && !Number.isNaN(+starts)
        && typeof item.status === 'string'
        && participants.every(t => Number.isSafeInteger(t?.id) && t.id > 0 && typeof t.name === 'string' && t.name.trim()),
      'The feed returned an invalid match.', 502);
      for (const t of participants) team.run(t.id,t.name);
      const score = item.score?.fullTime;
      const goals = [score?.home ?? null,score?.away ?? null];
      requireThat(goals.every(g => g === null || (Number.isSafeInteger(g) && g >= 0)), 'Invalid match score.',502);
      match.run(item.id,starts.toISOString(),item.status,participants[0].id,participants[1].id,...goals);
    }
    db.prepare(`INSERT INTO sync_state VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET
      last_sync=excluded.last_sync,source=excluded.source`).run(new Date().toISOString(),source);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function seed(db) {
  if (!process.env.FOOTBALL_DATA_TOKEN && !db.prepare('SELECT 1 FROM sync_state').get()) importMatches(db,sample,'sample');
}
export async function sync(db) {
  const key = process.env.FOOTBALL_DATA_TOKEN;
  if (!key) {
    requireThat(db.prepare('SELECT source FROM sync_state').get()?.source !== 'live',
      'Use a fresh data directory to switch to sample mode.',409);
    importMatches(db,sample,'sample');
    return;
  }
  // Demo IDs and live IDs have independent namespaces. Preserve the cached mode until reset.
  const previous = db.prepare('SELECT source FROM sync_state').get();
  requireThat(!previous || previous.source === 'live','Use a fresh data directory to switch to live mode.',409);
  try {
    const response = await fetch('https://api.football-data.org/v4/competitions/PL/matches',
      {headers:{'X-Auth-Token':key},signal:AbortSignal.timeout(6000),redirect:'error'});
    requireThat(response.ok,'The football feed is unavailable. Cached results are still shown.',502);
    importMatches(db,await response.json(),'live');
  } catch {
    requireThat(false,'The football feed is unavailable. Cached results are still shown.',502);
  }
}
export async function act(db, role, data) {
  if (data.action === 'sync') {
    requireThat(!process.env.FOOTBALL_DATA_TOKEN,'Run the sync command for live data.',403);
    await sync(db);
    return 'Sample feed refreshed.';
  }
  const team = number(data.id,1,Number.MAX_SAFE_INTEGER);
  if (data.action === 'follow') {
    db.prepare('INSERT OR IGNORE INTO follows VALUES(?,?)').run(role,team);
    return 'Team followed.';
  }
  requireThat(data.action === 'unfollow','Unknown action.');
  db.prepare('DELETE FROM follows WHERE supporter=? AND team=?').run(role,team);
  return 'Team unfollowed.';
}
export function view(db, role, token, query) {
  const filters = [['all', 'All matches'], ['following', 'Following'], ['upcoming', 'Scheduled'], ['results', 'Results']];
  const requested = query.get('show');
  const active = filters.some(([key]) => key === requested) ? requested : 'all';
  const filterNav = filters.map(([key, label]) =>
    `<a href="?show=${key}"${active === key ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const statuses = { FINISHED: 'Full time', TIMED: 'Scheduled', SCHEDULED: 'Scheduled',
    IN_PLAY: 'In play', PAUSED: 'Half time', POSTPONED: 'Postponed', CANCELLED: 'Cancelled' };
  const state = db.prepare('SELECT * FROM sync_state').get();
  const teams = db.prepare(`SELECT teams.*, follows.team followed FROM teams
    LEFT JOIN follows ON teams.id=follows.team AND follows.supporter=? ORDER BY name`).all(role);
  const matches = db.prepare(`SELECT matches.*, home.name home_name, away.name away_name FROM matches
    JOIN teams home ON matches.home=home.id JOIN teams away ON matches.away=away.id
    WHERE (?=0 OR EXISTS (SELECT 1 FROM follows WHERE supporter=? AND team IN (matches.home,matches.away)))
    AND (?=0 OR status='FINISHED') AND (?=0 OR status IN ('TIMED','SCHEDULED'))
    ORDER BY CASE WHEN status='FINISHED' THEN starts END DESC, starts LIMIT 80`)
    .all(Number(active==='following'),role,Number(active==='results'),Number(active==='upcoming'));
  const time = new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'});
  return grid(card('Matches', `<nav class="filters" aria-label="Filter matches">${filterNav}</nav>`
    + (matches.map(m => row(`<strong>${esc(m.home_name)} vs ${esc(m.away_name)}</strong>
       <br><small>${esc(time.format(new Date(m.starts)))} · ${esc(statuses[m.status] ?? m.status)}</small>`,
       m.home_score !== null && m.away_score !== null ? `<span class="pill">${m.home_score}–${m.away_score}</span>` : '')).join('') || empty)),
    card('Data source', state ? `<p>${esc(state.source === 'sample' ? 'Sample' : 'Premier League')} feed · synced ${esc(time.format(new Date(state.last_sync)))} Madrid time</p>`
      + (!process.env.FOOTBALL_DATA_TOKEN ? form(token,'sync','','Refresh sample feed') : '') : '<p>No imports yet.</p>')
    + card('Teams', teams.map(t => row(esc(t.name),form(token,t.followed ? 'unfollow' : 'follow',
      hidden('id',t.id),t.followed ? 'Unfollow' : 'Follow'))).join('') || empty));
}
