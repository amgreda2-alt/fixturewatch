export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c]);

export const card = (title, content) => `<section class="card"><h2>${esc(title)}</h2>${content}</section>`;
export const row = (label, action = '') => `<div class="row"><div>${label}</div>${action}</div>`;
export const field = (name, label, type = 'text', value = '') =>
  `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="160"${type === 'password' ? ' autocomplete="current-password"' : ''} required></label>`;
export const select = (name, label, options) =>
  `<label>${esc(label)}<select name="${name}" required>${options.map(([id, title]) =>
    `<option value="${esc(id)}">${esc(title)}</option>`).join('')}</select></label>`;
export const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
export const form = (token, action, fields, label) =>
  `<form method="post">${hidden('csrf', token)}${hidden('action', action)}${fields}<button>${esc(label)}</button></form>`;
export const empty = '<p class="muted">Nothing to show yet.</p>';
export const grid = (...columns) => `<div class="grid">${columns.map(c => `<div>${c}</div>`).join('')}</div>`;

export class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function requireThat(condition, message, status) {
  if (!condition) throw new Problem(message, status);
}
export function number(value, min = 1, max = 1_000_000) {
  const parsed = Number(value);
  requireThat(/^\d+$/.test(value ?? '') && Number.isSafeInteger(parsed) && parsed >= min && parsed <= max,
    `Enter a whole number from ${min} to ${max}.`);
  return parsed;
}
export function name(value) {
  const trimmed = value?.trim() ?? '';
  requireThat(trimmed.length > 0 && trimmed.length <= 160, 'Enter between 1 and 160 characters.');
  return trimmed;
}
