import test from 'node:test';
import assert from 'node:assert/strict';
import {exampleEvents} from './ledger.mjs';

test('the desk respects pending quantities and never forks a saved ledger after a failed write', async () => {
  const nodes = new Map();
  const byId = id => {
    if (!nodes.has(id)) nodes.set(id, {
      add() {}, querySelectorAll: () => [], classList: {toggle() {}}, scrollIntoView() {},
      addEventListener(type, fn) { this[type] = fn; },
    });
    return nodes.get(id);
  };
  const draft = {value: '2', defaultValue: '4', closest: () => ({dataset: {stock: 'marigold'}})};
  const redraw = {value: '4', focus() { this.focused = true; }};
  let raw = JSON.stringify({version: 1, events: exampleEvents()});
  let full = true;
  const writes = [];
  Object.assign(globalThis, {
    document: {getElementById: byId, activeElement: draft, querySelectorAll: () => [draft],
      querySelector: selector => selector.includes('marigold') ? redraw : null},
    window: byId('window'), Option: class {},
    FormData: class {get() { return '2'; }},
    sessionStorage: {setItem() {}, getItem() {}},
    localStorage: {
      getItem: () => raw,
      setItem(key, next) {
        if (full) throw new Error('Quota exceeded');
        writes.push(next);
        raw = next;
      },
    },
  });
  Object.defineProperty(globalThis, 'navigator', {value: {locks: {request: (_, fn) => fn()}}, configurable: true});
  byId('desk').value = 'practice';
  await import('./app.mjs');
  const submit = () => byId('match-list').submit({preventDefault() {},
    target: {dataset: {stock: 'marigold'}, querySelector: () => ({disabled: false})}});
  await submit();
  assert.equal(byId('hold-total').textContent, '0');
  assert.equal(writes.length, 0);
  assert.match(byId('notice').textContent, /could not save/i);
  assert.doesNotMatch(byId('storage-label').textContent, /session only/i);
  full = false;
  await submit();
  assert.equal(writes.length, 1);
  assert.equal(byId('hold-total').textContent, '2');
  byId('window').storage({key: 'sheet-relay-v1:practice'});
  assert.equal(redraw.value, '2');
  assert.equal(redraw.focused, true);
  raw = null;
  byId('window').storage({key: null});
  assert.equal(byId('hold-total').textContent, '0');
});
