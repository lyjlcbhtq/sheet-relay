import { auditCsv, exampleEvents, grades, held, matches, netCollected, replay, totals } from './ledger.mjs';

const byId = id => document.getElementById(id);
const escaped = text => String(text).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const format = number => new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(number);
const size = item => `${item.width} × ${item.height} mm`;
const key = desk => `sheet-relay-v1:${desk}`;
const seed = name => name === 'practice' ? exampleEvents() : [];
const temporary = new Map();
let desk = 'practice';
let state = replay([]);
let selected = '';
let posting = '';
let auditLimit = 7;

function notice(text, error = false) {
  byId('notice').textContent = text;
  byId('notice').classList.toggle('error', error);
}

function readDesk(name) {
  if (temporary.has(name)) return temporary.get(name);
  const raw = localStorage.getItem(key(name));
  if (raw === null) return seed(name);
  const data = JSON.parse(raw);
  if (data?.version !== 1 || !Array.isArray(data.events)) throw new Error('Unrecognized saved ledger.');
  return data.events;
}

function drawRequests() {
  const requests = [...state.requests.values()];
  if (!state.requests.has(selected)) selected = requests[0]?.id ?? '';
  byId('requests-count').textContent = requests.length;
  byId('request-list').innerHTML = requests.map(request => `
    <button class="request" type="button" data-request="${request.id}" aria-pressed="${request.id === selected}">
      <span class="studio">${escaped(request.studio)}</span><span class="line"><strong>${escaped(request.title)}</strong><span class="need">${request.open} open</span></span>
      <span class="sub">${escaped(request.grade)} · ${size(request)}</span>
    </button>`).join('') || '<p class="empty">Add a studio request to start matching.</p>';
}

function drawMatches() {
  const request = state.requests.get(selected);
  const rows = request ? matches(state, selected) : [...state.stocks.values()].map(stock => ({ stock, max: 0, reason: '' }));
  const ready = rows.filter(row => row.max > 0);
  const other = rows.filter(row => !row.max);
  byId('match-count').textContent = `${ready.length} compatible ${ready.length === 1 ? 'lot' : 'lots'}`;
  byId('request-brief').innerHTML = request ? `<div class="brief"><strong>${escaped(request.studio)}</strong> needs ${request.open} more for ${escaped(request.title)}.
    <span class="sub">${escaped(request.grade)} · ${size(request)} · ${request.turn ? 'Quarter-turn allowed' : 'Orientation fixed'}</span></div>` : '';
  byId('match-list').innerHTML = ready.map(({ stock, max, reason }) => `
    <form class="lot" data-stock="${stock.id}">
      <span class="swatch color-${[...state.stocks.keys()].indexOf(stock.id) % 4}" aria-hidden="true"></span>
      <div><span class="studio">${escaped(stock.studio)}</span><h3>${escaped(stock.title)}</h3><p class="sub">${size(stock)} · ${stock.available} available</p>
        <div class="tags"><span class="tag">${reason}</span><span class="tag ${stock.atRisk ? 'risk' : ''}">${stock.atRisk ? 'Headed to recycling' : 'Kept in storage'}</span></div></div>
      <div class="quantity-action"><label><span class="sr">Sheets to reserve from ${escaped(stock.title)}</span><input class="qty" name="qty" type="number" required value="${max}" min="1" max="${max}" step="1"></label>
        <button class="reserve" type="submit">Reserve</button></div>
    </form>`).join('') || `<p class="empty">${!request ? 'Select a request to see compatible lots.' : request.open ? 'No available lot meets this request. Post surplus or check the other shelf stock.' : 'All requested sheets are reserved or collected.'}</p>`;
  byId('other-stocks').hidden = !other.length;
  if (!request && other.length) byId('other-stocks').open = true;
  byId('other-count').textContent = `${request ? 'Other shelf stock' : 'Shelf inventory'} (${other.length})`;
  byId('other-list').innerHTML = other.map(({ stock, reason }) => `<div class="other"><span><b>${escaped(stock.title)}</b>
    · ${escaped(stock.studio)} · ${size(stock)} · ${stock.available} available</span><span>${reason}</span></div>`).join('');
}

function drawTickets() {
  const tickets = [...state.tickets.values()].reverse();
  byId('ticket-count').textContent = tickets.length;
  byId('tickets').innerHTML = tickets.map(ticket => {
    const stock = state.stocks.get(ticket.stockId);
    const request = state.requests.get(ticket.requestId);
    const onHold = held(ticket);
    const pickedUp = netCollected(ticket);
    const number = String(ticket.number).padStart(2, '0');
    return `<article class="ticket" data-ticket="${ticket.id}">
      <div><span class="ticket-id">HANDOFF ${number}</span><h3>${escaped(stock.studio)} → ${escaped(request.studio)}</h3>
        <p class="sub">${escaped(stock.title)} for ${escaped(request.title)} · ${onHold} on hold · ${pickedUp} net collected</p></div>
      ${onHold || pickedUp ? `<div class="quantity-action"><label>Qty <input class="qty ticket-quantity" required aria-label="Handoff ${number} quantity" type="number" min="1" step="1" max="${Math.max(onHold, pickedUp)}" value="1"></label>
        ${onHold ? '<button class="movement collect" data-movement="collect">Collect</button><button class="movement" data-movement="release">Release hold</button>' : ''}
        ${pickedUp ? '<button class="movement return" data-movement="return">Return</button>' : ''}</div>` : '<span class="small-label">Closed</span>'}
    </article>`;
  }).join('') || '<p class="empty">A reservation creates a ticket here. Record a pickup when the sheets change hands.</p>';
}

function draw() {
  const sum = totals(state);
  byId('shelf-total').textContent = format(sum.shelf);
  byId('hold-total').textContent = format(sum.held);
  byId('pickup-total').textContent = format(sum.collected);
  byId('area-total').textContent = format(sum.riskArea / 100);
  drawRequests();
  drawMatches();
  drawTickets();
  const latest = state.audit.slice(-auditLimit).reverse();
  byId('audit-rows').innerHTML = latest.map(row => `<tr><td>${escaped(row.label)}${row.ticket ? ` · ${String(row.ticket).padStart(2, '0')}` : ''}</td>
    <td>${escaped(row.detail)}</td><td>${row.quantity}</td><td class="${row.delta > 0 ? 'pos' : row.delta < 0 ? 'neg' : ''}">${row.delta > 0 ? '+' : ''}${format(row.delta / 100)} cm²</td></tr>`).join('') || '<tr><td colspan="4">No movements recorded.</td></tr>';
  byId('more-audit').hidden = latest.length === state.audit.length;
  byId('storage-label').textContent = `${desk === 'practice' ? 'Fictional practice records' : 'Your local stockroom'} · ${temporary.has(desk) ? 'Session only' : 'Saved on this device'}`;
}

// Do not replace a quantity someone is typing with a new maximum or the default 1.
// Keep the updated constraints, so an amount that no longer fits must be reviewed.
function refreshDesk() {
  const requestId = selected;
  const pending = [...document.querySelectorAll('input.qty')]
    .filter(input => input === document.activeElement || input.value !== input.defaultValue)
    .map(input => {
      const {stock, ticket} = input.closest('[data-stock], [data-ticket]').dataset;
      const selector = stock ? `[data-stock="${stock}"]` : `[data-ticket="${ticket}"]`;
      return {stock, selector, value: input.value, focused: input === document.activeElement};
    });
  state = replay(readDesk(desk));
  draw();
  for (const field of pending) {
    if (field.stock && selected !== requestId) continue;
    const input = document.querySelector(field.selector + ' input.qty');
    if (!input) continue;
    input.value = field.value;
    if (field.focused) input.focus({preventScroll: true});
  }
}

function openDesk() {
  desk = byId('desk').value;
  try { sessionStorage.setItem('sheet-relay-current', desk); } catch { /* Desk selection still works for this session. */ }
  selected = '';
  auditLimit = 7;
  notice('');
  try {
    if (!navigator.locks) throw new Error('Persistent cross-tab locking unavailable.');
    state = replay(readDesk(desk));
  } catch {
    if (!temporary.has(desk)) temporary.set(desk, seed(desk));
    state = replay(temporary.get(desk));
    notice('Local storage is unavailable or unreadable. This session has its own desk.', true);
  }
  draw();
}

async function commit(fields, after) {
  const name = desk;
  const id = globalThis.crypto?.randomUUID?.() ?? `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const event = { ...fields, id, at: new Date().toISOString() };
  const append = () => {
    const updated = [...readDesk(name), event];
    const next = replay(updated);
    if (temporary.has(name)) temporary.set(name, updated);
    else {
      try { localStorage.setItem(key(name), JSON.stringify({ version: 1, events: updated })); }
      catch {
        throw new Error('Could not save the change. No movement was recorded. Check browser storage and try again.');
      }
    }
    if (name === desk) {
      state = next;
      if (event.type === 'request') selected = event.id;
      draw();
      after?.(next.audit.at(-1));
    }
  };
  try {
    if (temporary.has(name)) append();
    else await navigator.locks.request(key(name), append);
    return true;
  } catch (error) {
    try { refreshDesk(); } catch { /* Keep the last readable view. */ }
    notice(error.message, true);
    return false;
  }
}

byId('desk').addEventListener('change', openDesk);
window.addEventListener('storage', event => {
  if ((event.key !== null && event.key !== key(desk)) || temporary.has(desk)) return;
  try {
    refreshDesk();
    notice('Updated from another tab.');
  } catch { notice('Could not read the latest saved ledger.', true); }
});
byId('request-list').addEventListener('click', event => {
  const button = event.target.closest('[data-request]');
  if (!button) return;
  selected = button.dataset.request;
  drawRequests();
  drawMatches();
  byId('request-list').querySelector(`[data-request="${selected}"]`)?.focus({ preventScroll: true });
});
byId('match-list').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector('button');
  if (submit.disabled) return;
  submit.disabled = true;
  const quantity = Number(new FormData(form).get('qty'));
  const ok = await commit({ type: 'reserve', stockId: form.dataset.stock, requestId: selected, quantity }, record => {
    notice(`Reserved ${record.quantity} on handoff ${String(record.ticket).padStart(2, '0')}.`);
    byId('handoffs').scrollIntoView({ block: 'nearest' });
  });
  if (!ok) submit.disabled = false;
});
byId('tickets').addEventListener('click', async event => {
  const button = event.target.closest('[data-movement]');
  if (!button || button.disabled) return;
  const ticket = button.closest('[data-ticket]');
  const amount = ticket.querySelector('input');
  if (!amount.reportValidity()) return;
  button.disabled = true;
  const ok = await commit({ type: button.dataset.movement, ticketId: ticket.dataset.ticket, quantity: amount.valueAsNumber }, record => {
    notice(`${record.label} · ${record.quantity} ${record.quantity === 1 ? 'sheet' : 'sheets'} on handoff ${String(record.ticket).padStart(2, '0')}.`);
  });
  if (!ok) button.disabled = false;
});

const dialog = byId('new-entry');
const form = byId('entry-form');
for (const grade of grades) byId('grade').add(new Option(grade, grade));
function showForm(type) {
  posting = type;
  form.reset();
  const offer = type === 'offer';
  byId('dialog-title').textContent = byId('submit-entry').textContent = offer ? 'Post surplus' : 'Add request';
  byId('name-label').firstElementChild.textContent = offer ? 'Lot name' : 'Request name';
  byId('destination-field').hidden = !offer;
  byId('turn-field').hidden = offer;
  byId('form-error').textContent = '';
  dialog.showModal();
  form.elements.studio.focus();
}
byId('post-offer').onclick = () => showForm('offer');
byId('post-request').onclick = () => showForm('request');
dialog.querySelectorAll('.close').forEach(button => button.addEventListener('click', () => dialog.close()));
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (byId('submit-entry').disabled) return;
  byId('submit-entry').disabled = true;
  const data = new FormData(form);
  const values = { type: posting, studio: String(data.get('studio')).trim(), title: String(data.get('title')).trim(), grade: data.get('grade'),
    width: Number(data.get('width')), height: Number(data.get('height')), quantity: Number(data.get('quantity')) };
  if (posting === 'offer') values.atRisk = data.get('destination') === 'recycling';
  else values.turn = form.elements.turn.checked;
  const ok = await commit(values, row => notice(row.label + '.'));
  byId('submit-entry').disabled = false;
  if (ok) dialog.close();
  else byId('form-error').textContent = byId('notice').textContent;
});
byId('more-audit').onclick = () => { auditLimit += 12; draw(); };
byId('export-audit').onclick = () => {
  const url = URL.createObjectURL(new Blob([auditCsv(state)], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `sheet-relay-${desk}-audit.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
try {
  if (sessionStorage.getItem('sheet-relay-current') === 'local') byId('desk').value = 'local';
} catch { /* Start on the practice desk. */ }
openDesk();
