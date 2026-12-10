import test from 'node:test';
import assert from 'node:assert/strict';
import { auditCsv, exampleEvents, held, matches, maxEvents, netCollected, replay, sheetArea, totals } from './ledger.mjs';

const at = '2026-12-10T09:00:00.000Z';
const reserve = (id, quantity, stockId = 'marigold', requestId = 'critique') => ({ type: 'reserve', id, at, quantity, stockId, requestId });
const move = (type, quantity, id = type, ticketId = 'r1') => ({ type, quantity, id, at, ticketId });

function conservation(state) {
  for (const stock of state.stocks.values()) {
    const tickets = [...state.tickets.values()].filter(ticket => ticket.stockId === stock.id);
    assert.equal(stock.quantity, stock.available + tickets.reduce((n, ticket) => n + held(ticket) + netCollected(ticket), 0));
    assert.ok(stock.available >= 0);
  }
  for (const request of state.requests.values()) {
    const tickets = [...state.tickets.values()].filter(ticket => ticket.requestId === request.id);
    assert.equal(request.quantity, request.open + tickets.reduce((n, ticket) => n + held(ticket) + netCollected(ticket), 0));
    assert.ok(request.open >= 0);
  }
  const physicallyHeld = [...state.tickets.values()].reduce((n, ticket) => {
    assert.ok(held(ticket) >= 0 && netCollected(ticket) >= 0);
    const stock = state.stocks.get(ticket.stockId);
    return n + (stock.atRisk ? netCollected(ticket) * sheetArea(stock) : 0);
  }, 0);
  assert.equal(totals(state).riskArea, physicallyHeld);
}

test('eligibility checks material, exact whole-sheet dimensions, permitted orientation and studio', () => {
  const events = exampleEvents();
  let state = replay(events);
  const results = matches(state, 'critique');
  assert.deepEqual(results.slice(0, 2).map(row => [row.stock.id, row.max, row.reason]), [
    ['marigold', 4, 'Quarter-turn match'], ['ivory', 2, 'Straight match'],
  ]);
  assert.equal(matches(state, 'liner').find(row => row.stock.id === 'drawing').reason, 'Different sheet size');
  assert.equal(matches(state, 'critique').find(row => row.stock.id === 'grey').reason, 'Different material');
  events.find(event => event.id === 'critique').turn = false;
  state = replay(events);
  assert.equal(matches(state, 'critique').find(row => row.stock.id === 'marigold').reason, 'Quarter-turn unavailable');
  events.find(event => event.id === 'critique').studio = '  SCREEN ROOM  ';
  assert.equal(matches(replay(events), 'critique').find(row => row.stock.id === 'marigold').reason, 'Same studio');
});

test('partial pickup, material return and hold release reconcile inventory, demand and net impact', () => {
  const events = exampleEvents();
  const run = [
    [reserve('r1', 3), [14, 3, 0, 0, 1]],
    [move('collect', 2), [14, 1, 2, 86400, 1]],
    [move('return', 1), [15, 1, 1, 43200, 2]],
    [move('release', 1), [16, 0, 1, 43200, 3]],
    [reserve('r2', 1, 'ivory'), [15, 1, 1, 43200, 2]],
    [move('collect', 1, 'ordinary', 'r2'), [15, 0, 2, 43200, 2]],
  ];
  for (const [event, expected] of run) {
    events.push(event);
    const state = replay(events);
    const balance = totals(state);
    assert.deepEqual([balance.shelf, balance.held, balance.collected, balance.riskArea, state.requests.get('critique').open], expected);
    conservation(state);
  }
});

test('reservations cannot over-allocate across multiple lots or requests, including stale attempts', () => {
  const seed = exampleEvents();
  const full = [...seed, reserve('r1', 4)];
  assert.throws(() => replay([...full, reserve('race', 1, 'ivory')]), /already covered/);
  assert.throws(() => replay([...seed, reserve('r1', 3, 'ivory')]), /between 1 and 2/);
  assert.throws(() => replay([...seed, reserve('r1', 1, 'drawing', 'liner')]), /Different sheet size/);
  const extraRequest = { ...seed.find(e => e.id === 'critique'), id: 'second', quantity: 6, studio: 'Textile lab' };
  assert.throws(() => replay([...full, extraRequest, reserve('r2', 4, 'marigold', 'second')]), /between 1 and 3/);
  conservation(replay(full));
});

test('overcollection, double pickup, double return, invalid quantities and missing tickets fail', () => {
  const initial = [...exampleEvents(), reserve('r1', 2)];
  for (const event of [move('collect', 3), move('return', 1), move('collect', 0), move('release', -1), move('release', 1.2),
    move('collect', '1'), move('return', 1, 'x', 'absent')]) {
    assert.throws(() => replay([...initial, event]), RangeError);
  }
  const collected = [...initial, move('collect', 2)];
  assert.throws(() => replay([...collected, move('collect', 1, 'again')]), /no sheets on hold/);
  const returned = [...collected, move('return', 2)];
  assert.throws(() => replay([...returned, move('return', 1, 'again')]), /no collected sheets/);
  assert.throws(() => replay([...returned, reserve('r1', 1)]), /unique ID/);
  const cycled = replay([...returned, reserve('r2', 2), move('collect', 2, 'pickup2', 'r2')]);
  assert.equal(totals(cycled).riskArea, 86400);
  conservation(cycled);
});

test('ledger input is bounded and replay leaves the original event records untouched', () => {
  const stock = exampleEvents()[0];
  for (const fields of [{ width: 0 }, { width: 1.5 }, { height: 5001 }, { quantity: 1001 }, { quantity: NaN },
    { studio: ' ' }, { title: 'x'.repeat(66) }, { grade: 'Glass' }, { atRisk: 1 }, { id: '<bad>' }, { at: 'unknown' }, { type: 'invent' }]) {
    assert.throws(() => replay([{ ...stock, ...fields }]), RangeError);
  }
  assert.throws(() => replay(Array(maxEvents + 1)), /supports/);
  const events = exampleEvents();
  const snapshot = structuredClone(events);
  assert.deepEqual(totals(replay(events)), totals(replay(snapshot)));
  assert.deepEqual(events, snapshot);
});

test('CSV includes stable references, signed material movements and formula-safe studio text', () => {
  const seed = exampleEvents();
  seed[0].studio = '=Example, "A"';
  const events = [...seed, reserve('r1', 2), move('collect', 2), move('return', 1)];
  const csv = auditCsv(replay(events));
  assert.match(csv, /"event_id","utc_time"/);
  assert.ok(csv.includes('"\'=Example, ""A""'));
  assert.ok(csv.trimEnd().endsWith('"-43200","43200"'));
  assert.equal(csv.trimEnd().split('\r\n').length, events.length + 1);
});

test('generated mixed movement histories preserve material and demand at every step', () => {
  let seed = 902;
  const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 2 ** 32 * n); };
  for (let trial = 0; trial < 18; trial++) {
    const events = exampleEvents();
    for (let i = 0; i < 60; i++) {
      const state = replay(events);
      conservation(state);
      const candidates = [];
      for (const request of state.requests.values()) {
        for (const match of matches(state, request.id).filter(row => row.max)) {
          candidates.push(reserve('ev-' + i, 1 + random(match.max), match.stock.id, request.id));
        }
      }
      for (const ticket of state.tickets.values()) {
        if (held(ticket)) {
          candidates.push(move('collect', 1 + random(held(ticket)), 'ev-' + i, ticket.id));
          candidates.push(move('release', 1 + random(held(ticket)), 'ev-' + i, ticket.id));
        }
        if (netCollected(ticket)) candidates.push(move('return', 1 + random(netCollected(ticket)), 'ev-' + i, ticket.id));
      }
      if (!candidates.length) break;
      events.push(candidates[random(candidates.length)]);
    }
    conservation(replay(events));
  }
});
