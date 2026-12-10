export const grades = ['Mount board', 'Drawing paper', 'Greyboard', 'Cover card'];
export const maxEvents = 1500;
const movements = new Set(['collect', 'release', 'return']);

function requireThat(condition, message) {
  if (!condition) throw new RangeError(message);
}
function word(value, field) {
  requireThat(typeof value === 'string' && value.trim().length > 0 && value.length <= 65, `Enter ${field} in 1–65 characters.`);
  return value.trim();
}
function integer(value, field, max) {
  requireThat(Number.isSafeInteger(value) && value >= 1 && value <= max, `${field} must be a whole number between 1 and ${max}.`);
  return value;
}
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const sheetArea = stock => stock.width * stock.height;
export const netCollected = ticket => ticket.collected - ticket.returned;
export const held = ticket => ticket.quantity - ticket.collected - ticket.released;

export function matchLot(stock, request) {
  if (sameName(stock.studio, request.studio)) return { reason: 'Same studio', max: 0 };
  if (stock.grade !== request.grade) return { reason: 'Different material', max: 0 };
  const straight = stock.width === request.width && stock.height === request.height;
  const turned = stock.height === request.width && stock.width === request.height;
  if (!straight && !turned) return { reason: 'Different sheet size', max: 0 };
  if (!straight && !request.turn) return { reason: 'Quarter-turn unavailable', max: 0 };
  if (!stock.available) return { reason: 'No sheets left on shelf', max: 0 };
  if (!request.open) return { reason: 'Request already covered', max: 0 };
  return { reason: straight ? 'Straight match' : 'Quarter-turn match', turned: !straight, max: Math.min(stock.available, request.open) };
}

export function matches(state, requestId) {
  const request = state.requests.get(requestId);
  if (!request) return [];
  return [...state.stocks.values()].map(stock => ({ stock, ...matchLot(stock, request) })).sort((a, b) =>
    Number(b.max > 0) - Number(a.max > 0) ||
    Number(b.stock.atRisk) - Number(a.stock.atRisk) ||
    b.max - a.max
  );
}

function register(state, event) {
  const item = {
    id: event.id, title: word(event.title, 'the item name'), studio: word(event.studio, 'the studio name'),
    width: integer(event.width, 'Width', 5000), height: integer(event.height, 'Height', 5000),
    quantity: integer(event.quantity, 'Sheet quantity', 1000), grade: event.grade,
  };
  requireThat(grades.includes(item.grade), 'Choose one of the available material grades.');
  if (event.type === 'offer') {
    requireThat(typeof event.atRisk === 'boolean', 'Choose the destination if this lot goes unclaimed.');
    state.stocks.set(item.id, { ...item, available: item.quantity, atRisk: event.atRisk });
    return { label: 'Surplus posted', detail: `${item.studio} · ${item.title}`, quantity: item.quantity, delta: 0,
      stockId: item.id, grade: item.grade, width: item.width, height: item.height, nextStop: event.atRisk ? 'Recycling' : 'Storage' };
  }
  requireThat(typeof event.turn === 'boolean', 'Choose whether a quarter-turn is allowed.');
  state.requests.set(item.id, { ...item, open: item.quantity, turn: event.turn });
  return { label: 'Request posted', detail: `${item.studio} · ${item.title}`, quantity: item.quantity, delta: 0,
    requestId: item.id, grade: item.grade, width: item.width, height: item.height };
}

function reserve(state, event) {
  const stock = state.stocks.get(event.stockId);
  const request = state.requests.get(event.requestId);
  requireThat(stock && request, 'The surplus lot or request no longer exists.');
  const match = matchLot(stock, request);
  requireThat(match.max > 0, match.reason);
  const quantity = integer(event.quantity, 'Reservation quantity', match.max);
  const ticket = {
    id: event.id, number: state.tickets.size + 1, stockId: stock.id, requestId: request.id,
    quantity, collected: 0, returned: 0, released: 0, turned: match.turned,
  };
  stock.available -= quantity;
  request.open -= quantity;
  state.tickets.set(ticket.id, ticket);
  return { label: 'Reserved', ...ticketEvidence(state, ticket), quantity, delta: 0 };
}

function ticketEvidence(state, ticket) {
  const stock = state.stocks.get(ticket.stockId);
  return { detail: `${stock.studio} → ${state.requests.get(ticket.requestId).studio}`, ticket: ticket.number,
    stockId: stock.id, requestId: ticket.requestId, grade: stock.grade, width: stock.width, height: stock.height,
    nextStop: stock.atRisk ? 'Recycling' : 'Storage' };
}

function move(state, event) {
  const ticket = state.tickets.get(event.ticketId);
  requireThat(ticket, 'This handoff ticket does not exist.');
  const stock = state.stocks.get(ticket.stockId);
  const request = state.requests.get(ticket.requestId);
  const maximum = event.type === 'return' ? netCollected(ticket) : held(ticket);
  requireThat(maximum > 0, event.type === 'return' ? 'This ticket has no collected sheets to return.' : 'This ticket has no sheets on hold.');
  const quantity = integer(event.quantity, 'Movement quantity', maximum);
  let delta = 0;
  let label;
  if (event.type === 'collect') {
    ticket.collected += quantity;
    delta = stock.atRisk ? quantity * sheetArea(stock) : 0;
    label = 'Collected';
  } else {
    stock.available += quantity;
    request.open += quantity;
    if (event.type === 'return') {
      ticket.returned += quantity;
      delta = stock.atRisk ? -quantity * sheetArea(stock) : 0;
      label = 'Returned';
    } else {
      ticket.released += quantity;
      label = 'Hold released';
    }
  }
  return { label, ...ticketEvidence(state, ticket), quantity, delta };
}

export function replay(events) {
  requireThat(Array.isArray(events) && events.length <= maxEvents, `A local desk supports up to ${maxEvents} ledger rows.`);
  const state = { stocks: new Map(), requests: new Map(), tickets: new Map(), audit: [] };
  const ids = new Set();
  for (const event of events) {
    requireThat(event && typeof event === 'object', 'Each ledger row must be an event.');
    requireThat(typeof event.id === 'string' && /^[\w-]{1,75}$/.test(event.id) && !ids.has(event.id), 'Each ledger row needs a unique ID.');
    requireThat(typeof event.at === 'string' && event.at.length <= 40 && Number.isFinite(Date.parse(event.at)), 'The event timestamp is invalid.');
    ids.add(event.id);
    let entry;
    if (event.type === 'offer' || event.type === 'request') entry = register(state, event);
    else if (event.type === 'reserve') entry = reserve(state, event);
    else {
      requireThat(movements.has(event.type), 'Unknown ledger movement.');
      entry = move(state, event);
    }
    state.audit.push({ id: event.id, at: event.at, ...entry });
  }
  return state;
}

export function totals(state) {
  const sum = (items, select) => [...items].reduce((n, x) => n + select(x), 0);
  return {
    shelf: sum(state.stocks.values(), stock => stock.available),
    held: sum(state.tickets.values(), held),
    collected: sum(state.tickets.values(), netCollected),
    riskArea: sum(state.audit, row => row.delta),
    openRequests: sum(state.requests.values(), request => Number(request.open > 0)),
  };
}

export function auditCsv(state) {
  function csv(value) {
    const raw = String(value ?? '');
    const safe = /^[\s]*[=+@-]/.test(raw) && typeof value !== 'number' ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const rows = [['event_id', 'utc_time', 'movement', 'studio_or_route', 'ticket_number', 'stock_id', 'request_id', 'material',
    'sheet_width_mm', 'sheet_height_mm', 'unclaimed_destination', 'sheets', 'at_risk_area_delta_mm2', 'running_at_risk_area_mm2']];
  let balance = 0;
  for (const entry of state.audit) {
    balance += entry.delta;
    rows.push([entry.id, entry.at, entry.label, entry.detail, entry.ticket, entry.stockId, entry.requestId, entry.grade,
      entry.width, entry.height, entry.nextStop, entry.quantity, entry.delta, balance]);
  }
  return rows.map(row => row.map(csv).join(',')).join('\r\n') + '\r\n';
}

export function exampleEvents() {
  const stock = (id, title, studio, grade, width, height, quantity, atRisk) =>
    ({ id, type: 'offer', title, studio, grade, width, height, quantity, atRisk });
  const need = (id, title, studio, grade, width, height, quantity, turn) =>
    ({ id, type: 'request', title, studio, grade, width, height, quantity, turn });
  return [
    stock('marigold', 'Marigold mounts', 'Screen room', 'Mount board', 180, 240, 7, true),
    stock('ivory', 'Ivory mounts', 'Archive room', 'Mount board', 240, 180, 2, false),
    stock('drawing', 'Wide drawing sheets', 'Cartography lab', 'Drawing paper', 297, 420, 5, true),
    stock('grey', 'Greyboard panels', 'Model workshop', 'Greyboard', 250, 350, 3, true),
    need('critique', 'Critique mounts', 'Photo club', 'Mount board', 240, 180, 4, true),
    need('liner', 'Binding liners', 'Book arts', 'Drawing paper', 210, 297, 3, false),
    need('base', 'Model bases', 'Design studio', 'Greyboard', 250, 350, 3, false),
  ].map((event, i) => ({ ...event, at: `2026-12-10T08:0${i}:00.000Z` }));
}
