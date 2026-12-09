import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

if (process.env.CREWLOCAL_DATABASE_URL || process.env.CREWLOCAL_DATABASE_TOKEN) throw new Error("Unset hosted database configuration before running isolated checks.");

const directory = await mkdtemp(join(tmpdir(), 'crewlocal-verify-'));
const path = join(directory, 'isolated.sqlite');
const socket = createServer().listen(0, '127.0.0.1');
await once(socket, 'listening');
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const base = 'http://127.0.0.1:' + port;
const env = { ...process.env, CREWLOCAL_DB: path, BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), CREWLOCAL_OPERATOR_FEE_INR: '25.50' };
const run = randomUUID().slice(0, 8);
const password = randomBytes(24).toString('hex');
let server;
let serverLog = '';

// Each server restart uses the same port, so requests must not reuse sockets from the previous process.
function fetch(url, options = {}) {
  return globalThis.fetch(url, { ...options, headers: { ...options.headers, connection: 'close' } });
}

async function start() {
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], { env });
  server.stdout.on('data', data => { serverLog += data; });
  server.stderr.on('data', data => { serverLog += data; });
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) break;
    const response = await fetch(base + '/sign-in').catch(() => null);
    if (response?.ok) return;
    if (response?.status === 500) break;
    await delay(100);
  }
  throw new Error('Verification server did not become ready:\n' + serverLog);
}
async function stop() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exit = once(server, 'exit');
    server.kill();
    await exit;
  }
}

async function requestForm(endpoint, cookie, action, fields = {}) {
  const body = new URLSearchParams(fields);
  body.set('action', action);
  return fetch(base + '/api/' + endpoint, {
    method: 'POST',
    headers: { cookie, origin: base },
    body,
    redirect: 'manual',
  });
}

async function submit(cookie, action, fields = {}, error) {
  if (['apply', 'offer', 'confirm', 'decline', 'withdraw'].includes(action) && fields.requirement === undefined) {
    const reader = new DatabaseSync(path, { readOnly: true });
    try {
      const roles = reader.prepare('SELECT requirements.id FROM requirements JOIN shifts ON shifts.id = requirements.shift WHERE shifts.job = ?').all(fields.job);
      assert.equal(roles.length, 1, 'Supply an explicit requirement for a job with several roles or shifts.');
      fields = { ...fields, requirement: roles[0].id };
    } finally {
      reader.close();
    }
  }
  if (['check-in', 'check-out', 'no-show'].includes(action) && fields.version === undefined) {
    const reader = new DatabaseSync(path, { readOnly: true });
    try {
      const event = reader.prepare('SELECT id FROM latest_attendance WHERE requirement = ? AND worker = ?').get(fields.requirement, fields.worker);
      fields = { ...fields, version: event?.id ?? 0 };
    } finally {
      reader.close();
    }
  }
  const response = await requestForm('action', cookie, action, fields);
  assert.equal(response.status, 303);
  const location = response.headers.get('location');
  if (error) assert.match(new URL(location, base).searchParams.get('error') || '', error);
  else assert.equal(location, ['check-in', 'check-out', 'no-show', 'correct', 'close-shift'].includes(action) ? '/attendance/' + fields.job : action === 'profile' ? '/profile?saved=1' :
    action === 'withdraw' ? '/?view=applications&withdrawn=1' : ['confirm', 'decline'].includes(action) ? '/?view=applications' : '/');
}

function sessionCookie(response) {
  const cookie = response.headers.getSetCookie().find(value => value.startsWith('better-auth.session_token='));
  assert.ok(cookie, 'Expected a Better Auth session cookie');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  return cookie.split(';')[0];
}

async function page(cookie, path = '/') {
  const response = await fetch(base + path, { headers: { cookie: [cookie, 'crewlocal-language=en'].filter(Boolean).join('; ') }, redirect: 'manual' });
  return { status: response.status, location: response.headers.get('location'), html: (await response.text()).replaceAll('<!-- -->', '') };
}

async function messages(cookie, job, query = '') {
  const response = await fetch(base + '/api/rooms/' + job + '/messages' + query, { headers: { cookie } });
  assert.match(response.headers.get('cache-control'), /no-store/);
  return { status: response.status, ...await response.json() };
}

async function sendChat(cookie, job, body, key = randomUUID()) {
  return fetch(base + '/api/rooms/' + job + '/messages', {
    method: 'POST', headers: { cookie, origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ body, key }),
  });
}

function checkEmpty() {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    for (const table of ['user', 'jobs', 'applications', 'rooms', 'session', 'account', 'worker_profiles', 'shifts', 'requirements', 'attendance_events', 'shift_closures', 'notifications', 'room_messages', 'settlements', 'settlement_lines', 'settlement_adjustments', 'settlement_payments', 'shift_cancellations', 'cancellation_requests', 'job_issues']) {
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ' + table).get().count, 0, table);
    }
    assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name IN ('seed','sessions')").all().length, 0);
  } finally {
    db.close();
  }
}

async function verify() {
  await start();
  checkEmpty();
  await stop();
  await start();
  checkEmpty();
  const firstVisit = await (await fetch(base + '/')).text();
  assert.match(firstVisit, /The right people/);
  assert.match(firstVisit, /class="crew-landing"/);
  assert.doesNotMatch(firstVisit, /class="language-entry"/);
  assert.match((await page('')).html, /The right people/);
  assert.equal((await requestForm('action', '', 'post')).headers.get('location'), '/sign-in');
  console.log('PASS fresh migrations and restart leave users, jobs, applications, offers, rooms and sessions empty');

  const forbidden = await requestForm('account', '', 'sign-up', { name: 'Forbidden', email: 'forbidden@example.test', password, role: 'Operator' });
  assert.match(forbidden.headers.get('location'), /error=/);
  checkEmpty();
  assert.equal((await requestForm('auth/sign-up/email', '', 'sign-up')).status, 404);

  const db = new DatabaseSync(path, { readOnly: true });
  try {
    await bookingChecks(db);
  } finally {
    db.close();
  }
}

async function bookingChecks(db) {
  async function register(name, email, role) {
    const response = await requestForm('account', '', 'sign-up', { name, email, password, role });
    assert.equal(response.headers.get('location'), '/sign-in?created=1');
  }
  async function signIn(email, suppliedPassword = password) {
    const response = await requestForm('account', '', 'sign-in', { email, password: suppliedPassword });
    assert.equal(response.headers.get('location'), email === 'operator@example.test' ? '/pilot' : '/');
    return sessionCookie(response);
  }

  await register('Booking Customer', ' Booking@EXAMPLE.TEST ', 'Customer');
  await register('Ravi Kumar', 'ravi@example.test', 'Worker');
  const duplicate = await requestForm('account', '', 'sign-up', { name: 'Duplicate', email: 'BOOKING@example.test', password, role: 'Worker' });
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM user WHERE email = 'booking@example.test'").get().count, 1);
  assert.equal(db.prepare("SELECT role FROM user WHERE email = 'booking@example.test'").get().role, 'Customer');
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM user WHERE role = 'Operator'").get().count, 0);
  assert.equal(duplicate.status, 303);
  const customer = await signIn('BOOKING@EXAMPLE.TEST');
  const ravi = await signIn('ravi@example.test');
  const raviId = db.prepare("SELECT id FROM user WHERE email = 'ravi@example.test'").get().id;
  const credential = db.prepare("SELECT password FROM account WHERE userId = ?").get(raviId);
  assert.ok(credential.password && credential.password !== password);

  const cli = spawnSync(process.execPath, ['scripts/create-operator.mjs', 'Staffing Operator', 'operator@example.test'], { env, input: password + '\n', encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  const operator = await signIn('operator@example.test');
  const duplicateCli = spawnSync(process.execPath, ['scripts/create-operator.mjs', 'Unwanted Operator', 'booking@example.test'], { env, input: password + '\n', encoding: 'utf8' });
  assert.equal(duplicateCli.status, 1);
  assert.match(duplicateCli.stderr, /already belongs to an account/);
  for (const [cookie, message] of [[customer, /haven’t posted any jobs/], [ravi, /No shifts are available/], [operator, /No staffing requests/]]) {
    assert.match((await page(cookie)).html, message);
  }

  // Additional workers and a second customer are created through the server-side
  // library in the same isolated database to stay within public sign-up rate limits.
  Object.assign(process.env, { CREWLOCAL_DB: path, BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET });
  const { getAuth } = await import('../lib/auth.mjs');
  async function fixture(name, role = 'Worker') {
    const email = randomUUID() + '@example.test';
    const created = await getAuth().api.signUpEmail({ body: { name, email, password, role } });
    const response = await getAuth().api.signInEmail({ body: { email, password }, asResponse: true });
    assert.equal(response.status, 200);
    const cookie = sessionCookie(response);
    if (role === 'Worker') await submit(cookie, 'profile', { displayName: name, workArea: 'Sakchi' });
    return { id: created.user.id, cookie };
  }
  const { id: priyaId, cookie: priya } = await fixture('Priya Das');
  const { id: arjunId, cookie: arjun } = await fixture('Arjun Singh');
  const { id: meeraId, cookie: meera } = await fixture('Meera Roy');
  const { cookie: anotherCustomer } = await fixture('Another Customer', 'Customer');
  const secondSession = await getAuth().api.signInEmail({ body: { email: 'ravi@example.test', password }, asResponse: true });
  assert.equal(secondSession.status, 200);
  const signoutAccount = sessionCookie(secondSession);
  const signedOut = await requestForm('account', signoutAccount, 'sign-out');
  assert.equal(signedOut.headers.get('location'), '/sign-in');
  assert.match(signedOut.headers.getSetCookie().join(' '), /Max-Age=0/i);
  assert.match((await page(signoutAccount)).html, /The right people/);
  console.log('PASS public operator role rejected; email normalization and uniqueness, hashed passwords, CLI operator, sign-in, sign-out and empty states');

  async function checkPrivate(job) {
    for (const cookie of ['', anotherCustomer, meera, signoutAccount]) {
      const denied = await page(cookie, '/rooms/' + job);
      assert.equal(denied.status, 404);
      assert.doesNotMatch(denied.html, /Crew roster|Report to the private side entrance|Private Warehouse Lane/);
    }
    for (const cookie of [customer, operator, ravi]) assert.equal((await page(cookie, '/rooms/' + job)).status, 200);
  }
  const roomCount = job => db.prepare('SELECT COUNT(*) AS count FROM rooms WHERE job = ?').get(job).count;
  const count = (job, status) => db.prepare(`SELECT COUNT(*) AS count FROM applications
    JOIN requirements ON requirements.id = applications.requirement JOIN shifts ON shifts.id = requirements.shift
    WHERE shifts.job = ? AND status = ?`).get(job, status).count;
  const roomURL = job => '/rooms/' + job;
  let day = 0;
  const post = async (label, needed, details = {}) => {
    const title = run + ' ' + label;
    const date = new Date(Date.UTC(2030, 2, ++day)).toISOString().slice(0, 10);
    await submit(customer, 'post', {
      title, needed, description: 'Verification shift', area: 'Sakchi', starts: date + 'T09:00',
      ends: date + 'T12:00', pay: '650.50', ...details,
    });
    return db.prepare('SELECT id FROM jobs WHERE title = ?').get(title).id;
  };

  const operatorId = db.prepare("SELECT id FROM user WHERE role = 'Operator'").get().id;
  const customerId = db.prepare("SELECT id FROM user WHERE role = 'Customer' AND email = 'booking@example.test'").get().id;
  const alerts = (job, kind) => db.prepare('SELECT * FROM notifications WHERE job = ? AND kind = ? ORDER BY id').all(job, kind);
  const openAlert = (cookie, id) => page(cookie, '/notifications/' + id);
  const markRead = (cookie, id) => requestForm('notifications', cookie, 'mark-read', { id });
  const solo = await post('Solo shift', 1, {
    starts: '2030-02-11T09:00', ends: '2030-02-11T12:00', category: 'Warehouse', skillRequirements: 'Stock counting', address: 'Unit 17, Private Warehouse Lane',
  });
  await post('Other-area event', 1, { area: 'Bistupur', category: 'Events', starts: '2030-02-10T09:00', ends: '2030-02-10T12:00' });
  const beforeProfile = await page(ravi);
  assert.match(beforeProfile.html, /Solo shift/);
  assert.match(beforeProfile.html, /Stock counting/);
  assert.match(beforeProfile.html, /Complete profile to apply/);
  assert.doesNotMatch(beforeProfile.html, /Private Warehouse Lane/);
  await submit(ravi, 'apply', { job: solo }, /primary work area before applying/);
  assert.equal(count(solo, 'interested'), 0);
  await submit(ravi, 'profile', { displayName: 'Ravi Kumar', workArea: 'Kadma' });
  await submit(ravi, 'profile', new URLSearchParams([
    ['displayName', 'Ravi Kumar'], ['workArea', 'Sonari'], ['skills', 'Forklift inventory'],
    ['experience', 'Two years counting stock'], ['categories', 'Warehouse'], ['categories', 'Other'],
  ]));
  assert.match((await page(ravi, '/profile')).html, /Forklift inventory/);
  assert.doesNotMatch((await page(meera, '/profile?worker=' + raviId)).html, /Forklift inventory|ravi@example.test/);
  await submit(meera, 'profile', { worker: raviId, displayName: 'Meera Roy', workArea: 'Kadma' });
  assert.equal(db.prepare('SELECT work_area FROM worker_profiles WHERE worker = ?').get(raviId).work_area, 'Sonari');
  await submit(customer, 'profile', { displayName: 'Customer', workArea: 'Kadma' }, /only workers/i);
  for (const filter of ['area=Sakchi', 'category=Warehouse', 'date=2030-02-11', 'area=Sakchi&category=Warehouse&date=2030-02-11']) {
    const filtered = await page(ravi, '/?' + filter);
    assert.match(filtered.html, /Solo shift/);
    assert.doesNotMatch(filtered.html, /Other-area event/);
  }
  assert.match((await page(ravi, '/?area=Bistupur&category=Warehouse')).html, /No shifts match these filters/);
  assert.doesNotMatch((await page(operator)).html, /Forklift inventory/);
  await submit(operator, 'instructions', { job: solo, instructions: 'Report to the private side entrance.' });
  await submit(ravi, 'apply', { job: solo });
  await submit(ravi, 'apply', { job: solo });
  assert.equal(count(solo, 'interested'), 1);
  assert.match((await page(ravi, '/?view=applications')).html, /Interested/);
  assert.match((await page(ravi)).html, /1 slot available/);
  const desk = (await page(operator)).html;
  assert.match(desk, /Sonari/);
  assert.match(desk, /Forklift inventory/);
  assert.match(desk, /Two years counting stock/);
  assert.match(desk, /Warehouse, Other/);
  for (const html of [desk, (await page(customer)).html, (await page(meera)).html]) {
    assert.doesNotMatch(html, /ravi@example.test|Private Warehouse Lane/);
  }
  assert.doesNotMatch((await page(customer)).html, /Forklift inventory|Ravi Kumar/);
  assert.doesNotMatch((await page(meera)).html, /Forklift inventory|private side entrance/);
  console.log('PASS pre-profile browsing, profile gate and edits, independent filters, one application and operator-only profile visibility');
  await submit(operator, 'offer', { job: solo, worker: raviId });
  await submit(operator, 'offer', { job: solo, worker: raviId });
  assert.equal(count(solo, 'offered'), 1);
  const [soloOffer] = alerts(solo, 'offer');
  assert.equal(alerts(solo, 'offer').length, 1);
  assert.equal(soloOffer.recipient, raviId);
  assert.match((await page(ravi, '/notifications')).html, /Notifications \(1\).*Shift offer.*Offer received/);
  assert.equal((await openAlert(ravi, soloOffer.id)).location, '/?view=applications#assignment-' + soloOffer.requirement);
  assert.match((await page(ravi, '/?view=applications')).html, new RegExp('id="assignment-' + soloOffer.requirement + '"'));
  assert.equal((await openAlert(meera, soloOffer.id)).status, 404);
  assert.equal((await markRead(meera, soloOffer.id)).status, 404);
  assert.equal((await markRead(ravi, soloOffer.id)).headers.get('location'), '/notifications');
  const readAt = alerts(solo, 'offer')[0].readAt;
  assert.ok(readAt);
  await markRead(ravi, soloOffer.id);
  assert.equal(alerts(solo, 'offer')[0].readAt, readAt);
  const unread = await fetch(base + '/api/notifications', { headers: { cookie: ravi } });
  assert.deepEqual(await unread.json(), { unread: 0 });
  console.log('PASS retried offer sends one alert, links to the intended assignment, and only the recipient can open or mark it read');
  assert.match((await page(ravi, '/?view=applications')).html, /Accept offer/);
  assert.equal(roomCount(solo), 0);
  await Promise.all([submit(ravi, 'confirm', { job: solo }), submit(ravi, 'confirm', { job: solo })]);
  assert.equal(roomCount(solo), 1);
  assert.deepEqual(new Set(alerts(solo, 'room-ready').map(alert => alert.recipient)), new Set([customerId, raviId]));
  assert.equal(alerts(solo, 'room-ready').length, 2);
  const soloRoom = await page(ravi, roomURL(solo));
  assert.equal(soloRoom.status, 200);
  assert.match(soloRoom.html, /Crew roster/);
  assert.match(soloRoom.html, /Report to the private side entrance/);
  assert.match(soloRoom.html, /Unit 17, Private Warehouse Lane/);
  assert.doesNotMatch(soloRoom.html, /ravi@example.test|Forklift inventory/);
  assert.match(soloRoom.html, /Ravi Kumar/);
  await checkPrivate(solo);
  console.log('PASS registered customer, worker and CLI operator completed a one-worker booking; two confirmation requests created one room');

  const trio = await post('Three-person shift', 3);
  await Promise.all([ravi, priya, arjun].map(cookie => submit(cookie, 'apply', { job: trio })));
  assert.equal(count(trio, 'interested'), 3);
  assert.equal(roomCount(trio), 0);
  assert.match((await page(customer)).html, /0 of 3 confirmed/);
  await submit(meera, 'apply', { job: trio });
  await Promise.all([raviId, priyaId, arjunId].map(worker => submit(operator, 'offer', { job: trio, worker })));
  await submit(operator, 'offer', { job: trio, worker: meeraId }, /no available slots/i);
  await submit(operator, 'instructions', { job: trio, instructions: 'Meet beside the blue gate at 08:45.' });
  await Promise.all([ravi, priya].map(cookie => submit(cookie, 'confirm', { job: trio })));
  assert.equal(roomCount(trio), 1);
  assert.equal(count(trio, 'confirmed'), 2);
  assert.match((await page(customer)).html, /2 of 3 confirmed/);
  assert.equal((await page(operator, roomURL(trio))).status, 200);
  const onboarding = (await page(customer, roomURL(trio))).html;
  assert.match(onboarding, /Onboarding crew/);
  assert.match(onboarding, /Requested by.*Booking Customer/);
  assert.doesNotMatch(onboarding, /Crew ready/);
  assert.equal((await messages(ravi, trio)).status, 200);
  assert.equal((await messages(arjun, trio)).status, 404);
  assert.equal((await messages(meera, trio)).status, 404);
  assert.equal(alerts(trio, 'room-ready').length, 0);
  await Promise.all([submit(arjun, 'confirm', { job: trio }), submit(arjun, 'confirm', { job: trio })]);
  assert.equal(roomCount(trio), 1);
  const crewAlerts = alerts(trio, 'room-ready');
  assert.equal(crewAlerts.length, 4);
  assert.deepEqual(new Set(crewAlerts.map(alert => alert.recipient)), new Set([customerId, raviId, priyaId, arjunId]));
  console.log('PASS concurrent final confirmation sends exactly one room-ready alert per customer and crew recipient');
  assert.equal(count(trio, 'confirmed'), 3);
  for (const cookie of [customer, operator, ravi, priya, arjun]) {
    const room = await page(cookie, roomURL(trio));
    assert.equal(room.status, 200);
    for (const text of [/Crew ready/, /Meet beside the blue gate at 08:45/, /Ravi Kumar/, /Priya Das/, /Arjun Singh/]) {
      assert.match(room.html, text);
    }
  }
  const outsider = await page(meera, roomURL(trio));
  assert.equal(outsider.status, 404);
  assert.doesNotMatch(outsider.html, /Meet beside the blue gate/);
  assert.doesNotMatch((await page(meera, '/?view=rooms')).html, new RegExp('/rooms/' + trio + '"'));
  console.log('PASS three applications and two confirmations leave staffing open; concurrent retries of the third create exactly one room');
  console.log('PASS posting customer, operator and confirmed crew can open the room; an unselected applicant receives 404');

  const replacement = await post('Replacement shift', 1);
  await Promise.all([ravi, priya].map(cookie => submit(cookie, 'apply', { job: replacement })));
  await submit(priya, 'offer', { job: replacement, worker: priyaId }, /only the operator/i);
  await submit(operator, 'offer', { job: replacement, worker: raviId });
  await submit(operator, 'offer', { job: replacement, worker: priyaId }, /no available slots/i);
  const held = (await page(meera)).html;
  assert.match(held, /Slots currently held/);
  assert.match(held, /disabled="">I’m interested/);
  assert.match((await page(ravi, '/?view=applications')).html, /Offer received/);
  await submit(meera, 'apply', { job: replacement }, /no available slots/);
  assert.equal(count(replacement, 'interested'), 1);
  await submit(ravi, 'decline', { job: replacement });
  assert.match((await page(ravi, '/?view=applications')).html, /Declined/);
  await submit(meera, 'apply', { job: replacement });
  assert.equal(count(replacement, 'interested'), 2);
  await submit(operator, 'offer', { job: replacement, worker: priyaId });
  await submit(priya, 'confirm', { job: replacement });
  assert.equal(count(replacement, 'declined'), 1);
  assert.equal(roomCount(replacement), 1);
  assert.equal((await page(ravi, roomURL(replacement))).status, 404);
  console.log('PASS a pending offer reserves its slot, and declining releases the slot for another applicant');

  if (process.env.CREWLOCAL_VERIFY_LARGE === '1') {
    const large = await post('Forty-person event crew', 40);
    const crew = [];
    for (let index = 1; index <= 40; index++) crew.push(await fixture('Large Worker ' + index));
    const workers = crew.map(member => member.id);
    const cookies = crew.map(member => member.cookie);
    await Promise.all(cookies.map(cookie => submit(cookie, 'apply', { job: large })));
    await Promise.all(workers.map(worker => submit(operator, 'offer', { job: large, worker })));
    await Promise.all(cookies.slice(0, 39).map(cookie => submit(cookie, 'confirm', { job: large })));
    assert.equal(count(large, 'confirmed'), 39);
    assert.equal(roomCount(large), 1);
    await submit(cookies[39], 'confirm', { job: large });
    assert.equal(count(large, 'confirmed'), 40);
    assert.equal(roomCount(large), 1);
    const room = await page(customer, roomURL(large));
    assert.equal(room.status, 200);
    assert.equal(room.html.split('<ul class="roster">')[1].split('</ul>')[0].match(/<li>/g).length, 40);
    console.log('PASS forty workers applied, received offers and confirmed; the room opened at 40 of 40');
  }

  const legacyTimes = { starts: '2031-01-05T08:00', ends: '2031-01-05T12:00' };
  const legacy = await post('Existing shift before role staffing', 1, { ...legacyTimes, skillRequirements: 'Legacy skill' });
  const legacyOverlap = await post('Existing overlapping offer', 1, legacyTimes);
  await submit(ravi, 'apply', { job: legacy });
  await submit(ravi, 'apply', { job: legacyOverlap });
  await submit(operator, 'offer', { job: legacy, worker: raviId });
  const existingAccount = db.prepare('SELECT id, role FROM user WHERE id = ?').get(raviId);
  const originalRoomCount = db.prepare('SELECT COUNT(*) AS count FROM rooms').get().count;
  await stop();
  // Recreate the previous application schema on the isolated database. The old app
  // could issue overlapping offers, so exercise that case on the upgraded server.
  const prior = new DatabaseSync(path);
  try {
    prior.exec(`
      BEGIN IMMEDIATE;
      DROP TABLE settlement_payments; DROP TABLE settlement_adjustments; DROP TABLE settlement_lines; DROP TABLE settlements;
      ALTER TABLE jobs DROP COLUMN operator_fee;
      ALTER TABLE jobs DROP COLUMN review_status;
      ALTER TABLE jobs DROP COLUMN review_reason;
      ALTER TABLE jobs DROP COLUMN review_version;
      DROP TABLE notifications;
      DROP VIEW latest_attendance;
      DROP TABLE attendance_events;
      DROP TABLE shift_closures;
      ALTER TABLE applications RENAME TO staffing_applications;
      CREATE TABLE applications (
        job INTEGER NOT NULL REFERENCES jobs(id), worker TEXT NOT NULL REFERENCES user(id),
        status TEXT NOT NULL CHECK (status IN ('interested','offered','confirmed','declined')),
        PRIMARY KEY (job, worker)
      );
      INSERT INTO applications SELECT shifts.job, worker, status FROM staffing_applications
        JOIN requirements ON requirements.id = staffing_applications.requirement
        JOIN shifts ON shifts.id = requirements.shift;
      DROP TABLE staffing_applications;
      DROP TABLE shift_cancellations;
      DROP TABLE requirements;
      DROP TABLE shifts;
    `);
    prior.prepare("UPDATE applications SET status = 'offered' WHERE job = ? AND worker = ?").run(legacyOverlap, raviId);
    prior.exec('COMMIT');
  } finally {
    prior.close();
  }
  await start();
  assert.deepEqual(db.prepare('SELECT id, role FROM user WHERE id = ?').get(raviId), existingAccount);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM rooms').get().count, originalRoomCount);
  assert.equal(roomCount(solo), 1);
  const retainedRoom = await page(ravi, roomURL(solo));
  assert.equal(retainedRoom.status, 200);
  assert.match(retainedRoom.html, /Ravi Kumar/);
  assert.match(retainedRoom.html, /Private Warehouse Lane/);
  assert.equal(count(legacy, 'offered'), 1);
  const migrated = (await page(ravi, '/?view=applications')).html;
  assert.match(migrated, /Existing shift before role staffing/);
  assert.match(migrated, /Offer received/);
  assert.match(migrated, /Legacy skill/);
  assert.deepEqual(Object.values(db.prepare(`SELECT shifts.starts, shifts.ends, requirements.needed, requirements.pay, requirements.skills
    FROM requirements JOIN shifts ON shifts.id = requirements.shift WHERE shifts.job = ?`).get(legacy)),
    [legacyTimes.starts, legacyTimes.ends, 1, 65050, 'Legacy skill']);
  await submit(ravi, 'confirm', { job: legacy }, /overlapping offer or confirmation/);
  assert.equal(roomCount(legacy), 0);
  await submit(ravi, 'decline', { job: legacyOverlap });
  await Promise.all([submit(ravi, 'confirm', { job: legacy }), submit(ravi, 'confirm', { job: legacy })]);
  assert.equal(roomCount(legacy), 1);
  await checkPrivate(legacy);
  console.log('PASS migration preserves pending offers, staffing details and room links; confirmation rechecks legacy overlaps');

  const role = (name, needed = 1, pay = '700.00', skills = '') => ({ name, needed: String(needed), pay, skills });
  const segment = (name, date, start, end, ...roles) => ({ name, starts: date + 'T' + start, ends: date + 'T' + end, roles });
  const advancedPost = (label, shifts) => post(label, 1, { staffing: JSON.stringify(shifts) });
  const roleId = (job, shift, role) => db.prepare(`SELECT requirements.id FROM requirements
    JOIN shifts ON shifts.id = requirements.shift WHERE shifts.job = ? AND shifts.name = ? AND requirements.name = ?`).get(job, shift, role).id;
  const assign = async (job, requirement, member) => {
    await submit(member.cookie, 'apply', { job, requirement });
    await submit(operator, 'offer', { job, requirement, worker: member.id });
  };
  const staffingPage = await page(customer, '/post');
  assert.match(staffingPage.html, /Enter headcount and pay to see the estimated total/);
  assert.match(staffingPage.html, /Add roles or shifts/);
  assert.doesNotMatch(staffingPage.html, /<summary>Staffing breakdown</);

  const singleShift = await advancedPost('Loading assignment', [
    segment('Morning', '2031-02-01', '08:00', '11:00', role('Loader', 6, '700.00', 'Moving crates'), role('Supervisor', 2, '950.00')),
  ]);
  const loaders = roleId(singleShift, 'Morning', 'Loader');
  const supervisors = roleId(singleShift, 'Morning', 'Supervisor');
  const eight = [{ cookie: ravi, id: raviId }, { cookie: priya, id: priyaId }, { cookie: arjun, id: arjunId }, { cookie: meera, id: meeraId }];
  for (let index = 4; index < 8; index++) eight.push(await fixture('Staffing Worker ' + index));
  const listing = (await page(meera, '/?date=2031-02-01')).html.split('</main>')[0];
  assert.equal((listing.match(/<h3>[^<]*Loading assignment<\/h3>/g) || []).length, 1);
  for (const label of [/Loader/, /Supervisor/, /6 slots available/, /2 slots available/, /Moving crates/]) assert.match(listing, label);
  await submit(ravi, 'apply', { job: singleShift, requirement: supervisors });
  for (const [index, member] of eight.entries()) {
    const requirement = index < 6 ? loaders : supervisors;
    await assign(singleShift, requirement, member);
    if (index === 0) {
      await submit(operator, 'offer', { job: singleShift, requirement: supervisors, worker: raviId }, /overlapping offer or confirmation/);
      await submit(ravi, 'apply', { job: singleShift, requirement });
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM applications WHERE requirement = ? AND worker = ?').get(requirement, raviId).count, 1);
    }
    if (index !== 7) await submit(member.cookie, 'confirm', { job: singleShift, requirement });
  }
  assert.equal(count(singleShift, 'confirmed'), 7);
  assert.equal(roomCount(singleShift), 1);
  assert.match((await page(customer)).html, /1 of 2 confirmed/);
  await submit(eight[7].cookie, 'confirm', { job: singleShift, requirement: supervisors });
  assert.equal(roomCount(singleShift), 1);
  console.log('PASS six loaders and one supervisor leave the job unready until the second supervisor confirms');

  const twoShift = await advancedPost('Two-shift assignment', [
    segment('Morning', '2031-02-02', '08:00', '11:00', role('Morning loader')),
    segment('Afternoon', '2031-02-03', '11:00', '14:00', role('Afternoon loader')),
  ]);
  const morning = roleId(twoShift, 'Morning', 'Morning loader');
  const afternoon = roleId(twoShift, 'Afternoon', 'Afternoon loader');
  const filtered = (await page(meera, '/?date=2031-02-03')).html;
  assert.match(filtered, /Afternoon loader/);
  assert.doesNotMatch(filtered, /Morning loader/);
  await assign(twoShift, morning, eight[0]);
  await assign(twoShift, afternoon, eight[1]);
  assert.equal(roomCount(twoShift), 0);
  await submit(ravi, 'confirm', { job: twoShift, requirement: morning });
  assert.equal(roomCount(twoShift), 1);
  await Promise.all([
    submit(ravi, 'confirm', { job: twoShift, requirement: morning }),
    submit(priya, 'confirm', { job: twoShift, requirement: afternoon }),
    submit(priya, 'confirm', { job: twoShift, requirement: afternoon }),
  ]);
  assert.equal(roomCount(twoShift), 1);
  const grouped = (await page(customer, roomURL(twoShift))).html;
  assert.match(grouped, /Morning loader.*Ravi Kumar.*Afternoon loader.*Priya Das/);
  const concurrent = await advancedPost('Concurrent shifts', [
    segment('Morning', '2031-02-04', '08:00', '11:00', role('Morning crew')),
    segment('Afternoon', '2031-02-04', '11:00', '14:00', role('Afternoon crew')),
  ]);
  const first = roleId(concurrent, 'Morning', 'Morning crew');
  const last = roleId(concurrent, 'Afternoon', 'Afternoon crew');
  await assign(concurrent, first, eight[0]);
  await assign(concurrent, last, eight[1]);
  await Promise.all([submit(ravi, 'confirm', { job: concurrent, requirement: first }), submit(priya, 'confirm', { job: concurrent, requirement: last })]);
  assert.equal(count(concurrent, 'confirmed'), 2);
  assert.equal(roomCount(concurrent), 1);
  console.log('PASS grouped feed filters by shift; two shifts require both confirmations and concurrent final confirmations create one room');

  const firstJob = await post('First schedule', 1, { starts: '2031-02-05T08:00', ends: '2031-02-05T11:00' });
  const nextJob = await post('Back-to-back schedule', 1, { starts: '2031-02-05T11:00', ends: '2031-02-05T14:00' });
  const overlap = await post('Overlapping schedule', 1, { starts: '2031-02-05T10:00', ends: '2031-02-05T12:00' });
  for (const job of [firstJob, nextJob, overlap]) await submit(ravi, 'apply', { job });
  await submit(operator, 'offer', { job: firstJob, worker: raviId });
  await submit(operator, 'offer', { job: overlap, worker: raviId }, /overlapping offer or confirmation/);
  await submit(operator, 'offer', { job: nextJob, worker: raviId });
  await Promise.all([submit(ravi, 'confirm', { job: firstJob }), submit(ravi, 'confirm', { job: nextJob })]);
  await submit(operator, 'offer', { job: overlap, worker: raviId }, /overlapping offer or confirmation/);
  assert.equal(roomCount(firstJob), 1);
  assert.equal(roomCount(nextJob), 1);
  assert.equal(count(overlap, 'interested'), 1);
  console.log('PASS overlapping interest is allowed, overlapping offers are blocked, and back-to-back shifts confirm');

  const beforeUpgrade = db.prepare('SELECT requirement, worker, status FROM applications ORDER BY requirement, worker').all();
  const beforeRooms = db.prepare('SELECT job FROM rooms ORDER BY job').all();
  await stop();
  const previous = new DatabaseSync(path);
  try {
    previous.exec(`
      BEGIN IMMEDIATE;
      DROP TABLE settlement_payments; DROP TABLE settlement_adjustments; DROP TABLE settlement_lines; DROP TABLE settlements;
      DROP VIEW latest_attendance;
      DROP TABLE attendance_events;
      DROP TABLE shift_closures;
      ALTER TABLE applications RENAME TO withdrawal_applications;
      CREATE TABLE applications (
        requirement INTEGER NOT NULL REFERENCES requirements(id),
        worker TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('interested','offered','confirmed','declined')),
        PRIMARY KEY (requirement, worker)
      );
      INSERT INTO applications SELECT requirement, worker, status FROM withdrawal_applications;
      DROP TABLE withdrawal_applications;
      CREATE INDEX applications_worker_idx ON applications(worker, status);
      COMMIT;
    `);
  } finally {
    previous.close();
  }
  await start();
  assert.deepEqual(db.prepare('SELECT requirement, worker, status FROM applications ORDER BY requirement, worker').all(), beforeUpgrade);
  assert.deepEqual(db.prepare('SELECT job FROM rooms ORDER BY job').all(), beforeRooms);
  assert.equal((await page(ravi, roomURL(solo))).status, 200);
  assert.match((await page(ravi, '/?view=applications')).html, /Withdraw from assignment.*Solo shift.*Crew member.*Confirm withdrawal/);
  console.log('PASS the withdrawal migration preserves existing assignments and room links');

  assert.match((await page(ravi, roomURL(solo))).html, /Conversation/);
  const retryKey = randomUUID();
  const hello = '<b>Customer message, plain text</b>';
  const retriedSend = await Promise.all([sendChat(customer, solo, hello, retryKey), sendChat(customer, solo, hello, retryKey)]);
  assert.deepEqual(retriedSend.map(response => response.status).sort(), [200, 201]);
  assert.equal((await sendChat(customer, solo, 'A different message', retryKey)).status, 409);
  assert.equal((await sendChat(operator, solo, 'Operator message')).status, 201);
  assert.equal((await sendChat(ravi, solo, 'Worker message')).status, 201);
  assert.equal((await sendChat(customer, solo, ' '.repeat(5))).status, 400);
  assert.equal((await sendChat(customer, solo, 'a'.repeat(2001))).status, 400);
  for (const cookie of [customer, operator, ravi]) {
    const conversation = await messages(cookie, solo);
    assert.equal(conversation.status, 200);
    assert.deepEqual(conversation.messages.map(message => [message.senderName, message.senderRole]), [
      ['Booking Customer','Customer'], ['Staffing Operator','Operator'], ['Ravi Kumar','Worker'],
    ]);
    assert.equal(conversation.messages[0].body, hello);
    assert.ok(conversation.messages.every(message => Date.parse(message.sentAt)));
  }
  const unselected = await messages(meera, trio);
  assert.equal(unselected.status, 404);
  assert.equal((await sendChat(meera, trio, 'Not a crew member')).status, 404);
  const openTabCursor = (await messages(ravi, solo)).messages.at(-1).id;
  const volume = await Promise.all(Array.from({ length: 32 }, (_, index) => sendChat(customer, solo, 'Message ' + index)));
  assert.ok(volume.every(response => response.status === 201));
  const recent = await messages(ravi, solo);
  assert.equal(recent.messages.length, 30);
  assert.equal(recent.more, true);
  const olderPage = await messages(ravi, solo, '?before=' + recent.messages[0].id);
  assert.equal(olderPage.messages.length, 5);
  assert.equal(olderPage.more, false);
  assert.equal(olderPage.messages[0].body, hello);
  const pollingPage = await messages(ravi, solo, '?after=' + openTabCursor);
  assert.equal(pollingPage.messages.length, 30);
  const remaining = await messages(ravi, solo, '?after=' + pollingPage.messages.at(-1).id);
  assert.equal(remaining.messages.length, 2);
  console.log('PASS authorized room members exchange plain-text messages; retry keys, cursor pagination and unselected applicants are handled');

  await submit(customer, 'withdraw', { job: solo }, /only the assigned worker/i);
  await submit(arjun, 'withdraw', { job: solo, worker: raviId }, /own confirmed assignment/);
  await Promise.all([submit(ravi, 'withdraw', { job: solo }), submit(ravi, 'withdraw', { job: solo })]);
  const soloRole = roleId(solo, 'Shift', 'Crew member');
  const history = () => db.prepare('SELECT status, withdrawn_at FROM applications WHERE requirement = ? AND worker = ?').get(soloRole, raviId);
  assert.deepEqual(count(solo, 'withdrawn'), 1);
  const originalWithdrawal = history();
  assert.equal(originalWithdrawal.status, 'withdrawn');
  assert.ok(Date.parse(originalWithdrawal.withdrawn_at));
  await submit(ravi, 'withdraw', { job: solo });
  assert.deepEqual(history(), originalWithdrawal);
  assert.equal(count(solo, 'confirmed'), 0);
  assert.equal(roomCount(solo), 1);
  assert.equal((await page(ravi, roomURL(solo))).status, 404);
  assert.equal((await messages(ravi, solo, '?after=' + openTabCursor)).status, 404);
  assert.equal((await sendChat(ravi, solo, 'Former member')).status, 404);
  const withdrawalAlerts = alerts(solo, 'withdrawal');
  assert.equal(withdrawalAlerts.length, 2);
  assert.deepEqual(new Set(withdrawalAlerts.map(alert => alert.recipient)), new Set([customerId, operatorId]));
  assert.equal((await openAlert(operator, withdrawalAlerts.find(alert => alert.recipient === operatorId).id)).location, '/#job-' + solo);
  const reopenedRoom = await page(customer, roomURL(solo));
  assert.equal(reopenedRoom.status, 200);
  assert.match(reopenedRoom.html, /Replacement needed/);
  assert.match(reopenedRoom.html, /0 of 1 confirmed/);
  assert.doesNotMatch(reopenedRoom.html, /Ravi Kumar|Crew ready/);
  assert.match((await page(customer, '/?filter=staffing')).html, /Solo shift.*Replacement needed/);
  assert.match((await page(operator)).html, /Ravi Kumar.*Withdrawn/);
  const reopenedFeed = (await page(meera, '/?area=Sakchi&category=Warehouse&date=2030-02-11')).html;
  assert.match(reopenedFeed, /Solo shift.*Replacement needed.*1 slot available/);

  const replacements = [{ id: priyaId, cookie: priya }, { id: arjunId, cookie: arjun }];
  await Promise.all(replacements.map(member => submit(member.cookie, 'apply', { job: solo })));
  const offers = await Promise.all(replacements.map(async member => {
    const response = await requestForm('action', operator, 'offer', { job: solo, requirement: soloRole, worker: member.id });
    assert.equal(response.status, 303);
    return [member, response.headers.get('location')];
  }));
  assert.equal(offers.filter(([, location]) => location === '/').length, 1);
  const [offeredReplacement] = offers.find(([, location]) => location === '/');
  const [waiting, rejected] = offers.find(([, location]) => location !== '/');
  assert.match(new URL(rejected, base).searchParams.get('error'), /no available slots/i);
  assert.equal(count(solo, 'offered'), 1);
  assert.equal(count(solo, 'confirmed'), 0);
  assert.equal((await page(offeredReplacement.cookie, roomURL(solo))).status, 404);
  await submit(meera, 'apply', { job: solo }, /no available slots/i);
  await submit(waiting.cookie, 'confirm', { job: solo }, /outstanding offer/);
  await submit(offeredReplacement.cookie, 'decline', { job: solo });
  await submit(meera, 'apply', { job: solo });
  await submit(operator, 'offer', { job: solo, worker: waiting.id });
  await Promise.all([submit(waiting.cookie, 'confirm', { job: solo }), submit(waiting.cookie, 'confirm', { job: solo })]);
  assert.equal(count(solo, 'confirmed'), 1);
  assert.equal(count(solo, 'offered'), 0);
  assert.equal(roomCount(solo), 1);
  const replacementAlerts = alerts(solo, 'room-access');
  assert.equal(replacementAlerts.length, 1);
  assert.equal(replacementAlerts[0].recipient, waiting.id);
  assert.equal((await openAlert(waiting.cookie, replacementAlerts[0].id)).location, roomURL(solo));
  assert.deepEqual(alerts(solo, 'coverage-restored').map(alert => alert.recipient), [customerId]);
  assert.equal((await messages(waiting.cookie, solo, '?before=' + recent.messages[0].id)).messages[0].body, hello);
  assert.equal((await sendChat(waiting.cookie, solo, 'Replacement joined the original conversation')).status, 201);
  const restoredRoom = await page(waiting.cookie, roomURL(solo));
  assert.equal(restoredRoom.status, 200);
  assert.match(restoredRoom.html, /Crew ready/);
  assert.doesNotMatch(restoredRoom.html, /Replacement needed|Ravi Kumar/);
  assert.deepEqual(history(), originalWithdrawal);
  console.log('PASS a one-person withdrawal reopens the original room’s slot; competing offers, decline and confirmation restore coverage without a second room');

  const split = await advancedPost('Two assignments for one worker', [
    segment('Morning', '2031-02-06', '08:00', '11:00', role('Morning loader')),
    segment('Afternoon', '2031-02-06', '11:00', '14:00', role('Afternoon loader')),
  ]);
  const firstAssignment = roleId(split, 'Morning', 'Morning loader');
  const secondAssignment = roleId(split, 'Afternoon', 'Afternoon loader');
  await assign(split, firstAssignment, eight[0]);
  await assign(split, secondAssignment, eight[0]);
  await submit(ravi, 'confirm', { job: split, requirement: firstAssignment });
  await submit(ravi, 'confirm', { job: split, requirement: secondAssignment });
  await submit(ravi, 'withdraw', { job: split, requirement: firstAssignment });
  const retained = await page(ravi, roomURL(split));
  assert.equal(retained.status, 200);
  assert.match(retained.html, /Morning loader.*0 of 1 confirmed.*Replacement needed.*Afternoon loader.*1 of 1 confirmed.*Ravi Kumar/);
  assert.equal((retained.html.split('</main>')[0].match(/Ravi Kumar/g) || []).length, 2); // Account header and one roster entry.
  assert.equal(count(split, 'confirmed'), 1);
  assert.equal(count(split, 'withdrawn'), 1);
  assert.equal(roomCount(split), 1);
  assert.equal(alerts(split, 'room-ready').filter(alert => alert.recipient === raviId).length, 1);
  assert.equal((await messages(ravi, split)).status, 200);
  const affectedOnly = (await page(meera, '/?date=2031-02-06')).html;
  assert.match(affectedOnly, /Morning loader/);
  assert.doesNotMatch(affectedOnly, /Afternoon loader/);
  await assign(split, firstAssignment, eight[1]);
  await submit(priya, 'confirm', { job: split, requirement: firstAssignment });
  assert.match((await page(ravi, roomURL(split))).html, /Crew ready/);

  const incomplete = await post('Never fully staffed', 2);
  await Promise.all([ravi, priya, meera].map(cookie => submit(cookie, 'apply', { job: incomplete })));
  await submit(operator, 'offer', { job: incomplete, worker: raviId });
  await submit(ravi, 'confirm', { job: incomplete });
  await submit(ravi, 'withdraw', { job: incomplete });
  await submit(operator, 'offer', { job: incomplete, worker: priyaId });
  await submit(operator, 'offer', { job: incomplete, worker: meeraId });
  await submit(priya, 'confirm', { job: incomplete });
  assert.equal(roomCount(incomplete), 1);
  await submit(meera, 'confirm', { job: incomplete });
  assert.equal(roomCount(incomplete), 1);
  const accessAlert = alerts(incomplete, 'room-ready').find(alert => alert.recipient === priyaId);
  assert.equal((await openAlert(priya, accessAlert.id)).location, roomURL(incomplete));
  await submit(priya, 'withdraw', { job: incomplete });
  assert.equal((await openAlert(priya, accessAlert.id)).status, 404);
  assert.equal((await messages(meera, incomplete)).status, 200);

  const started = await post('Shift already started', 1);
  const ist = minutes => new Date(Date.now() + (330 + minutes) * 60_000).toISOString().slice(0, 16);
  const shiftId = (job, name = 'Shift') => db.prepare('SELECT id FROM shifts WHERE job = ? AND name = ?').get(job, name).id;
  const setShiftTimes = (shift, starts, ends) => {
    const fixtureDb = new DatabaseSync(path);
    try {
      fixtureDb.prepare('UPDATE shifts SET starts = ?, ends = ? WHERE id = ?').run(starts, ends, shift);
    } finally {
      fixtureDb.close();
    }
  };
  await submit(ravi, 'apply', { job: started });
  await submit(operator, 'offer', { job: started, worker: raviId });
  await submit(ravi, 'confirm', { job: started });
  const attendance = { job: started, shift: shiftId(started), requirement: roleId(started, 'Shift', 'Crew member'), worker: raviId };
  await submit(operator, 'check-in', attendance, /attendance opens/i);
  setShiftTimes(attendance.shift, ist(-45), ist(30));
  assert.match((await page(ravi, '/?view=applications')).html, /Contact the operator for help/);
  await submit(ravi, 'withdraw', { job: started }, /shift has started.*contact the operator/i);
  assert.equal(count(started, 'confirmed'), 1);
  console.log('PASS withdrawal affects only the selected shift, retains access through another assignment, blocks started shifts, and preserves first-time room rules');

  // Simulate a previously deployed database that already contains withdrawals.
  const withdrawalRows = db.prepare("SELECT * FROM applications WHERE status = 'withdrawn' ORDER BY requirement, worker").all();
  assert.ok(withdrawalRows.length > 0);
  const roomRows = db.prepare('SELECT job FROM rooms ORDER BY job').all();
  await stop();
  const preAttendance = new DatabaseSync(path);
  try {
    preAttendance.exec('DROP TABLE settlement_payments; DROP TABLE settlement_adjustments; DROP TABLE settlement_lines; DROP TABLE settlements; DROP VIEW latest_attendance; DROP TABLE attendance_events; DROP TABLE shift_closures; DROP TABLE notifications; DROP TABLE room_messages;');
  } finally {
    preAttendance.close();
  }
  await start();
  assert.deepEqual(db.prepare("SELECT * FROM applications WHERE status = 'withdrawn' ORDER BY requirement, worker").all(), withdrawalRows);
  assert.deepEqual(db.prepare('SELECT job FROM rooms ORDER BY job').all(), roomRows);
  assert.equal((await page(ravi, roomURL(started))).status, 200);
  assert.equal((await messages(ravi, started)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM notifications').get().count, 0);
  console.log('PASS attendance and coordination migrations preserve bookings, room links and withdrawal history');

  const eventsFor = ({ requirement, worker }) => db.prepare('SELECT * FROM attendance_events WHERE requirement = ? AND worker = ? ORDER BY id').all(requirement, worker);
  const operatorPage = '/attendance/' + started;
  assert.equal((await sendChat(ravi, started, 'Keep this message after closeout')).status, 201);
  assert.equal((await page(customer, operatorPage)).status, 404);
  assert.equal((await page(ravi, operatorPage)).status, 404);
  assert.match((await page(operator, operatorPage)).html, /Check in.*Mark no-show/);
  await submit(ravi, 'check-in', attendance, /only the operator/i);
  await submit(operator, 'check-out', attendance, /check in before checking out/i);
  await submit(operator, 'close-shift', attendance, /has not ended/);
  await Promise.all([submit(operator, 'check-in', attendance), submit(operator, 'check-in', attendance)]);
  assert.equal(eventsFor(attendance).length, 1);
  await submit(operator, 'no-show', attendance, /use a correction/i);
  const checkedIn = eventsFor(attendance)[0];
  assert.ok(Date.parse(checkedIn.checkedIn));
  assert.equal(checkedIn.recordedBy, db.prepare("SELECT id FROM user WHERE role = 'Operator'").get().id);
  assert.match((await page(ravi, '/?view=applications')).html, /Checked in.*Check-in.*IST/);
  setShiftTimes(attendance.shift, ist(-45), ist(-1));
  await submit(operator, 'close-shift', attendance, /check out or mark a no-show/i);
  await Promise.all([submit(operator, 'check-out', attendance), submit(operator, 'check-out', attendance)]);
  assert.equal(eventsFor(attendance).length, 2);
  const checkedOut = eventsFor(attendance)[1];
  assert.ok(checkedOut.checkedOut >= checkedIn.checkedIn);
  await Promise.all([submit(operator, 'close-shift', attendance), submit(operator, 'close-shift', attendance)]);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM shift_closures WHERE shift = ?').get(attendance.shift).count, 1);
  assert.match((await page(customer, roomURL(started))).html, /Completed.*read-only/);
  const completedChat = await messages(customer, started);
  assert.equal(completedChat.readOnly, true);
  assert.equal(completedChat.messages[0].body, 'Keep this message after closeout');
  assert.equal((await sendChat(operator, started, 'Blocked after closeout')).status, 409);
  assert.equal((await messages(ravi, started)).messages.length, 1);
  console.log('PASS completed rooms retain chat history and reject new messages');
  const settlementRow = job => db.prepare('SELECT * FROM settlements WHERE job = ?').get(job);
  const payoutRows = job => db.prepare('SELECT * FROM settlement_lines WHERE job = ? ORDER BY id').all(job);
  const financeUrl = job => '/settlements/' + job;
  const financeRequest = (cookie, job, action, fields) => requestForm('settlements/' + job, cookie, action, fields);
  async function finance(job, action, fields = {}, expectedError) {
    const response = await financeRequest(operator, job, action, { revision: settlementRow(job)?.revision, ...fields });
    assert.equal(response.status, 303);
    const location = response.headers.get('location');
    if (expectedError) assert.match(new URL(location, base).searchParams.get('error') || '', expectedError);
    else assert.equal(location, financeUrl(job));
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM settlements WHERE job = ?').get(started).count, 1);
  assert.equal(settlementRow(started).fee, 2550);
  assert.equal(payoutRows(started)[0].amount, 65050);
  const correction = { ...attendance, version: checkedOut.id, status: 'checked_out', checkedIn: ist(-30), checkedOut: ist(-15) };
  await submit(operator, 'correct', correction, /correction reason/i);
  await submit(operator, 'correct', { ...correction, checkedOut: ist(-40), reason: 'Invalid order' }, /checkout cannot precede/i);
  await submit(operator, 'correct', { ...correction, status: 'checked_in', reason: 'Cannot undo closeout' }, /closed shift requires/i);
  await Promise.all([submit(operator, 'correct', { ...correction, reason: 'Private attendance audit note' }),
    submit(operator, 'correct', { ...correction, reason: 'Private attendance audit note' })]);
  const log = eventsFor(attendance);
  assert.equal(log.length, 3);
  assert.equal(settlementRow(started).needsReview, 1);
  assert.match((await page(operator, financeUrl(started))).html, /Attendance changed.*Recalculate draft/);
  await finance(started, 'finalize', {}, /recalculate/i);
  await finance(started, 'recalculate');
  assert.equal(settlementRow(started).needsReview, 0);
  assert.equal(log[2].action, 'correct');
  assert.equal(JSON.parse(log[2].previous).checkedOut, checkedOut.checkedOut);
  assert.notEqual(log[2].checkedOut, checkedOut.checkedOut);
  assert.equal(log[2].recordedBy, checkedIn.recordedBy);
  assert.match((await page(operator, operatorPage)).html, /Staffing Operator.*Private attendance audit note.*Previous value.*New value/);
  for (const html of [(await page(customer)).html, (await page(ravi, '/?view=applications')).html, (await page(ravi, roomURL(started))).html]) {
    assert.doesNotMatch(html, /Private attendance audit note/);
  }
  console.log('PASS one worker checks in, checks out and completes; duplicate events, unauthorized updates and invalid corrections are prevented');

  const shortJob = await advancedPost('Short first shift', [
    segment('First', '2032-02-06', '08:00', '16:00', role('Loader', 3), role('Supervisor')),
    segment('Later', '2032-02-06', '12:00', '18:00', role('Later worker', 2)),
  ]);
  const loader = roleId(shortJob, 'First', 'Loader');
  const supervisor = roleId(shortJob, 'First', 'Supervisor');
  const later = roleId(shortJob, 'Later', 'Later worker');
  const firstShift = shiftId(shortJob, 'First');
  const laterShift = shiftId(shortJob, 'Later');
  const firstWorker = { job: shortJob, shift: firstShift, requirement: loader, worker: raviId };
  const firstSupervisor = { ...firstWorker, requirement: supervisor, worker: arjunId };
  await assign(shortJob, loader, eight[0]);
  await submit(ravi, 'confirm', { job: shortJob, requirement: loader });
  await assign(shortJob, supervisor, eight[2]);
  await submit(arjun, 'confirm', { job: shortJob, requirement: supervisor });
  await assign(shortJob, loader, eight[3]);
  await submit(meera, 'confirm', { job: shortJob, requirement: loader });
  await submit(meera, 'withdraw', { job: shortJob, requirement: loader });
  await assign(shortJob, loader, eight[4]);
  await submit(eight[4].cookie, 'confirm', { job: shortJob, requirement: loader });
  await assign(shortJob, loader, eight[1]);
  await submit(priya, 'apply', { job: shortJob, requirement: later });
  await submit(operator, 'offer', { job: shortJob, requirement: later, worker: priyaId }, /overlapping offer/);
  setShiftTimes(firstShift, ist(-60), '2032-02-06T16:00');
  await submit(priya, 'confirm', { job: shortJob, requirement: loader }, /staffing is closed/i);
  await submit(priya, 'apply', { job: shortJob, requirement: supervisor }, /staffing is closed/i);
  await submit(operator, 'offer', { job: shortJob, requirement: loader, worker: meeraId }, /staffing is closed/i);
  assert.match((await page(priya, '/?view=applications')).html, /Offer expired/);
  const expired = alerts(shortJob, 'offer').find(alert => alert.recipient === priyaId && alert.requirement === loader);
  assert.equal((await openAlert(priya, expired.id)).location, '/?view=applications#assignment-' + loader);
  assert.match((await page(priya, '/notifications')).html, /Short first shift.*Offer expired/);
  await submit(operator, 'offer', { job: shortJob, requirement: later, worker: priyaId });
  assert.equal(roomCount(shortJob), 1);
  assert.equal((await page(operator, '/attendance/' + shortJob)).status, 200);
  await submit(operator, 'no-show', firstWorker);
  await submit(operator, 'check-in', firstSupervisor);
  await submit(operator, 'check-out', firstSupervisor);
  const replacementAttendance = { ...firstWorker, worker: eight[4].id };
  await submit(operator, 'check-in', replacementAttendance);
  await submit(operator, 'check-out', replacementAttendance);
  setShiftTimes(firstShift, ist(-60), ist(-1));
  await submit(operator, 'close-shift', firstWorker);
  const customerJob = (await page(customer)).html;
  assert.match(customerJob, /Short first shift.*Loader.*<dt>No-shows<\/dt><dd>1<\/dd>.*<dt>Unfilled<\/dt><dd>1<\/dd>/);
  const shortCard = customerJob.split('</article>').find(article => article.includes('<h3>' + run + ' Short first shift'));
  assert.ok(shortCard);
  assert.doesNotMatch(shortCard, /Completed/);
  await submit(priya, 'confirm', { job: shortJob, requirement: later });
  await assign(shortJob, later, eight[2]);
  await submit(arjun, 'confirm', { job: shortJob, requirement: later });
  assert.equal(roomCount(shortJob), 1);
  setShiftTimes(laterShift, ist(-30), ist(-1));
  const laterArjun = { job: shortJob, shift: laterShift, requirement: later, worker: arjunId };
  await submit(operator, 'check-in', laterArjun);
  await submit(operator, 'check-out', laterArjun);
  await submit(operator, 'no-show', { ...laterArjun, worker: priyaId });
  await submit(operator, 'close-shift', laterArjun);
  assert.equal(eventsFor(firstSupervisor).at(-1).status, 'checked_out');
  assert.equal(eventsFor(laterArjun).at(-1).status, 'checked_out');
  assert.match((await page(operator, '/attendance/' + shortJob)).html, /Completed/);
  assert.equal(roomCount(shortJob), 1);

  const blocked = { job: split, shift: shiftId(split, 'Morning'), requirement: firstAssignment, worker: raviId };
  setShiftTimes(blocked.shift, ist(-60), ist(-30));
  await submit(operator, 'check-in', blocked, /only available for confirmed assignments/);
  assert.equal(eventsFor(blocked).length, 0);
  console.log('PASS short shifts close with distinct no-show and unfilled counts, expired holds release, later staffing continues, and withdrawn attendance is blocked');

  // Simulate adding settlement tables to an existing installation with closed jobs.
  await stop();
  const beforeFinance = new DatabaseSync(path);
  try {
    beforeFinance.exec('DROP TABLE settlement_payments; DROP TABLE settlement_adjustments; DROP TABLE settlement_lines; DROP TABLE settlements;');
  } finally {
    beforeFinance.close();
  }
  env.CREWLOCAL_OPERATOR_FEE_INR = '40.00';
  await start();
  assert.equal(settlementRow(started).fee, 2550);
  assert.equal(settlementRow(shortJob).fee, 2550);
  assert.equal((await page(customer, roomURL(started))).status, 200);
  assert.equal((await messages(ravi, started)).messages[0].body, 'Keep this message after closeout');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM settlements').get().count, 2);
  console.log('PASS migration backfills one draft per completed job and preserves agreed fees, bookings, history and room links');

  assert.equal(payoutRows(shortJob).length, 6);
  assert.deepEqual(payoutRows(shortJob).map(line => line.outcome).sort(), ['checked_out','checked_out','checked_out','no_show','no_show','withdrawn']);
  assert.equal(payoutRows(shortJob).find(line => line.worker === eight[4].id).amount, 70000);
  assert.equal(payoutRows(shortJob).filter(line => line.worker === arjunId && line.amount === 70000).length, 2);
  const reviewed = await page(operator, financeUrl(shortJob));
  assert.match(reviewed.html, /Draft total.*2,125\.50/);
  assert.match(reviewed.html, /No-show.*Withdrawn.*Unfilled/);
  await finance(shortJob, 'finalize');
  assert.equal(settlementRow(shortJob).finalTotal, 212550);
  const shortCustomer = (await page(customer, financeUrl(shortJob))).html;
  assert.match(shortCustomer, /2,125\.50/);
  assert.doesNotMatch(shortCustomer, /Staffing Worker|Ravi Kumar|Worker payouts/);
  const ownShort = (await page(arjun, financeUrl(shortJob))).html;
  assert.match(ownShort, /First · Supervisor.*Later · Later worker/);
  assert.doesNotMatch(ownShort, /First · Loader|Staffing Worker|Customer bill/);
  console.log('PASS multi-shift bill separates no-shows, a withdrawal and unfilled slots and pays the confirmed replacement at the saved rate');

  const line = payoutRows(started)[0];
  await finance(started, 'draft-amount', { line: line.id, amount: '650.00' }, /enter a reason/i);
  await finance(started, 'draft-amount', { line: line.id, amount: '650.00', reason: 'Internal agreed draft change' });
  await Promise.all([finance(started, 'finalize'), finance(started, 'finalize')]);
  const finalized = settlementRow(started);
  assert.equal(finalized.finalTotal, 67550);
  assert.equal(payoutRows(started)[0].prefill, 65050);
  assert.equal(payoutRows(started)[0].amount, 65000);
  const paidOn = ist(0).slice(0, 10);
  const receipt = { key: randomUUID(), amount: '200.00', paidOn, method: 'Cash', reference: 'Customer receipt A' };
  await Promise.all([finance(started, 'record-payment', receipt), finance(started, 'record-payment', receipt)]);
  const paymentRows = () => db.prepare('SELECT * FROM settlement_payments WHERE job = ? ORDER BY id').all(started);
  assert.equal(paymentRows().length, 1);
  await finance(started, 'record-payment', { ...receipt, amount: '201.00' }, /different payment/);
  const firstReceipt = paymentRows()[0];
  const paidBill = (await page(customer, financeUrl(started))).html;
  assert.match(paidBill, /Remaining.*475\.50/);
  await finance(started, 'record-payment', { ...receipt, key: randomUUID(), amount: '100.00', line: line.id, reference: 'Private worker payout A' });
  assert.match((await page(ravi, financeUrl(started))).html, /Partially paid.*Remaining.*550\.00/);
  assert.match((await page(customer, financeUrl(started))).html, /Remaining.*475\.50/);
  assert.doesNotMatch((await page(customer, financeUrl(started))).html, /Private worker payout A|Internal agreed draft change/);
  assert.doesNotMatch((await page(ravi, financeUrl(started))).html, /Customer receipt A|Private worker payout A/);
  const competing = await Promise.all([1, 2].map(() => financeRequest(operator, started, 'record-payment',
    { ...receipt, key: randomUUID(), amount: '300.00' })));
  assert.equal(competing.filter(response => response.headers.get('location') === financeUrl(started)).length, 1);
  assert.match(new URL(competing.find(response => response.headers.get('location') !== financeUrl(started)).headers.get('location'), base).searchParams.get('error'), /outstanding balance/);
  await Promise.all([finance(started, 'reverse-payment', { payment: firstReceipt.id, reason: 'Duplicate paper receipt' }),
    finance(started, 'reverse-payment', { payment: firstReceipt.id, reason: 'Duplicate paper receipt' })]);
  assert.equal(paymentRows().filter(payment => payment.reversalOf === firstReceipt.id).length, 1);
  assert.match((await page(customer, financeUrl(started))).html, /Remaining.*375\.50.*Reversal/);
  assert.equal((await page(anotherCustomer, financeUrl(started))).status, 404);
  assert.equal((await page(meera, financeUrl(started))).status, 404);
  assert.equal((await financeRequest(customer, started, 'record-payment', receipt)).status, 403);
  assert.equal((await financeRequest(ravi, started, 'record-payment', receipt)).status, 403);
  assert.doesNotMatch((await page(ravi, roomURL(started))).html, /Customer receipt A|Private worker payout A/);
  console.log('PASS private receipt and payout balances stay separate; partial payments, retries, concurrent caps and reversals are safe');

  await submit(operator, 'correct', { ...attendance, version: eventsFor(attendance).at(-1).id, status: 'no_show', noShowAt: ist(-10), reason: 'Attendance rechecked' });
  const linked = db.prepare('SELECT * FROM settlement_adjustments WHERE job = ?').get(started);
  assert.equal(linked.suggested, -65050);
  assert.equal(linked.amount, null);
  assert.equal(settlementRow(started).finalTotal, finalized.finalTotal);
  assert.equal(payoutRows(started)[0].amount, 65000);
  assert.match((await page(operator, financeUrl(started))).html, /Attendance correction.*Pending review/);
  await finance(started, 'approve-adjustment', { adjustment: linked.id, amount: '-650.00', reason: 'Approve correction up to the original payout' });
  assert.equal(settlementRow(started).finalTotal, 67550);
  assert.equal(payoutRows(started)[0].amount, 65000);
  assert.match((await page(ravi, financeUrl(started))).html, /Overpaid.*100\.00/);
  assert.match((await page(customer, financeUrl(started))).html, /Original final bill.*675\.50.*Total due.*25\.50/);
  await stop();
  await start();
  assert.equal(paymentRows().length, 4);
  assert.equal(db.prepare('SELECT amount FROM settlement_adjustments WHERE id = ?').get(linked.id).amount, -65000);
  console.log('PASS pre-final attendance changes require review, and post-final corrections remain linked without rewriting original amounts');

  await stop();
  env.CREWLOCAL_PILOT_MODE = '1';
  await start();
  assert.equal(db.prepare('SELECT review_status FROM jobs WHERE id = ?').get(started).review_status, 'approved');
  assert.equal((await page(customer, roomURL(started))).status, 200);
  const publicSignup = await requestForm('account', '', 'sign-up', {
    name: 'Pilot worker fixture', email: 'pilot-worker@example.test', password, role: 'Worker',
  });
  assert.equal(publicSignup.headers.get('location'), '/sign-in?created=1');


  const pilot = (cookie, action, fields) => requestForm('pilot', cookie, action, fields);
  const review = async (job, decision, reason = '') => {
    const version = db.prepare('SELECT review_version AS version FROM jobs WHERE id = ?').get(job).version;
    const result = await pilot(operator, 'review', { job, decision, version, reason });
    assert.equal(result.headers.get('location'), '/pilot');
  };
  const hidden = await post('Pilot review fixture', 1);
  assert.doesNotMatch((await page(meera)).html, /Pilot review fixture/);
  assert.match((await page(customer)).html, /Awaiting review.*Pilot review fixture/);
  assert.match((await page(operator, '/pilot')).html, /Job review queue.*Pilot review fixture.*Crew member/);
  await submit(meera, 'apply', { job: hidden }, /not approved/i);
  await submit(operator, 'offer', { job: hidden, worker: meeraId }, /not approved/i);
  const missingReason = await pilot(operator, 'review', { job: hidden, decision: 'changes', version: 0 });
  assert.match(new URL(missingReason.headers.get('location'), base).searchParams.get('error'), /reason/i);
  await review(hidden, 'changes', 'Specify the meeting area.');
  assert.match((await page(customer)).html, /Specify the meeting area.*Revise and resubmit/);
  assert.match((await page(customer, '/post?edit=' + hidden)).html, /Specify the meeting area.*Pilot review fixture/);
  assert.equal((await page(anotherCustomer, '/post?edit=' + hidden)).status, 404);
  await submit(customer, 'revise-job', { job: hidden, reviewVersion: 0, title: 'Pilot revised fixture', description: 'Revised scope', area: 'Sakchi',
    starts: '2033-01-01T12:00', ends: '2033-01-01T15:00', needed: 1, pay: '650.50' });
  assert.doesNotMatch((await page(meera)).html, /Pilot revised fixture/);
  await review(hidden, 'approved');
  assert.match((await page(meera)).html, /Pilot revised fixture/);
  await submit(meera, 'apply', { job: hidden });
  const declinedJob = await post('Pilot declined fixture', 1);
  await review(declinedJob, 'declined', 'Outside pilot scope.');
  assert.match((await page(customer)).html, /Outside pilot scope/);
  assert.doesNotMatch((await page(meera)).html, /Pilot declined fixture/);
  console.log('PASS public signup, server-side review gating, revision and approval preserve the live worker flow');

  const cancelJob = await advancedPost('Pilot partial closeout', [
    segment('Earlier', '2033-01-03', '08:00', '11:00', role('Earlier role')),
    segment('Future', '2033-01-03', '12:00', '15:00', role('Future role', 2)),
  ]);
  await review(cancelJob, 'approved');
  const earlierRole = roleId(cancelJob, 'Earlier', 'Earlier role');
  const futureRole = roleId(cancelJob, 'Future', 'Future role');
  const earlierShift = shiftId(cancelJob, 'Earlier');
  const futureShift = shiftId(cancelJob, 'Future');
  await assign(cancelJob, earlierRole, eight[0]);
  await submit(ravi, 'confirm', { job: cancelJob, requirement: earlierRole });
  await assign(cancelJob, futureRole, eight[1]);
  await assign(cancelJob, futureRole, eight[2]);
  await submit(priya, 'confirm', { job: cancelJob, requirement: futureRole });
  await submit(arjun, 'confirm', { job: cancelJob, requirement: futureRole });
  assert.equal(roomCount(cancelJob), 1);
  assert.equal((await sendChat(ravi, cancelJob, 'Keep the earlier shift conversation')).status, 201);
  setShiftTimes(earlierShift, ist(-60), ist(-10));
  const historical = { job: cancelJob, shift: earlierShift, requirement: earlierRole, worker: raviId };
  await submit(operator, 'check-in', historical);
  await submit(operator, 'check-out', historical);
  await submit(operator, 'close-shift', historical);
  await Promise.all([pilot(customer, 'request-cancellation', { job: cancelJob, reason: 'Future shift no longer needed.' }),
    pilot(customer, 'request-cancellation', { job: cancelJob, reason: 'Future shift no longer needed.' })]);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM cancellation_requests WHERE job = ?').get(cancelJob).count, 1);
  assert.match((await page(operator, '/pilot')).html, /Customer requested cancellation.*Future shift no longer needed.*Future role.*Priya Das.*Arjun Singh|Customer requested cancellation.*Future shift no longer needed.*Future role.*Arjun Singh.*Priya Das/);
  const cancellation = { job: cancelJob, shift: futureShift, reason: 'Cancelled before the next shift.' };
  await Promise.all([pilot(operator, 'cancel-shifts', cancellation), pilot(operator, 'cancel-shifts', cancellation)]);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM shift_cancellations WHERE shift = ?').get(futureShift).count, 1);
  const notified = alerts(cancelJob, 'cancellation').map(item => item.recipient);
  assert.deepEqual(new Set(notified), new Set([customerId, priyaId, arjunId]));
  assert.equal(notified.length, 3);
  assert.equal((await messages(priya, cancelJob)).status, 404);
  const preserved = await messages(ravi, cancelJob);
  assert.equal(preserved.readOnly, true);
  assert.equal(preserved.messages[0].body, 'Keep the earlier shift conversation');
  assert.equal(eventsFor(historical).length, 2);
  assert.equal(roomCount(cancelJob), 1);
  assert.equal(payoutRows(cancelJob).length, 1);
  assert.equal(payoutRows(cancelJob)[0].worker, raviId);
  await finance(cancelJob, 'finalize', {}, /review the cancelled shifts/i);
  await finance(cancelJob, 'finalize', { reviewCancellations: 'yes' });
  const preservedTotal = settlementRow(cancelJob).finalTotal;
  await pilot(operator, 'cancel-shifts', cancellation);
  assert.equal(settlementRow(cancelJob).finalTotal, preservedTotal);
  console.log('PASS partial cancellation preserves the earlier attendance, private room history and finalized settlement');

  const race = await advancedPost('Cancellation race fixture', [
    segment('Stays open', '2033-01-05', '08:00', '10:00', role('Remaining role', 2)),
    segment('Cancel only this', '2033-01-05', '10:00', '12:00', role('Cancelled role', 2)),
  ]);
  await review(race, 'approved');
  const keptRole = roleId(race, 'Stays open', 'Remaining role');
  const removedRole = roleId(race, 'Cancel only this', 'Cancelled role');
  const removedShift = shiftId(race, 'Cancel only this');
  await assign(race, keptRole, eight[0]);
  await assign(race, removedRole, eight[1]);
  await assign(race, removedRole, eight[2]);
  await Promise.all([
    requestForm('action', priya, 'confirm', { job: race, requirement: removedRole }),
    pilot(operator, 'cancel-shifts', { job: race, shift: removedShift, reason: 'Cut the later shift only.' }),
  ]);
  await submit(arjun, 'confirm', { job: race, requirement: removedRole }, /cancelled/i);
  await submit(ravi, 'confirm', { job: race, requirement: keptRole });
  assert.match((await page(arjun, '/?view=applications')).html, /Cancellation race fixture.*Cancelled role.*Cancelled/);
  assert.match((await page(operator)).html, /Cancelled role.*Staffing ended · 0 outstanding/);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM shift_cancellations WHERE shift = ?').get(shiftId(race, 'Stays open')).count, 0);
  assert.equal(alerts(race, 'cancellation').length, 3);
  await submit(meera, 'apply', { job: race, requirement: keptRole });
  console.log('PASS scoped cancellation releases offers and wins the acceptance race without affecting the other shift');

  const report = { job: cancelJob, category: 'Missing attendance', body: 'Confidential reporter detail.', key: randomUUID() };
  assert.equal((await pilot(ravi, 'report', report)).headers.get('location'), '/issues');
  const issue = db.prepare('SELECT id FROM job_issues WHERE reporter = ? AND requestKey = ?').get(raviId, report.key).id;
  const unrelated = await pilot(meera, 'report', { ...report, key: randomUUID() });
  assert.match(new URL(unrelated.headers.get('location'), base).searchParams.get('error'), /own job or assignment/);
  for (const cookie of [meera, customer, anotherCustomer]) {
    assert.doesNotMatch((await page(cookie, '/issues#issue-' + issue)).html, /Confidential reporter detail/);
    assert.equal((await pilot(cookie, 'resolve-issue', { issue, resolution: 'Unauthorized edit' })).status, 403);
  }
  const resolution = { issue, resolution: 'We checked your attendance record.', note: 'Private operator-only note.' };
  await Promise.all([pilot(operator, 'resolve-issue', resolution), pilot(operator, 'resolve-issue', resolution)]);
  const visibleIssue = (await page(ravi, '/issues')).html;
  assert.match(visibleIssue, /Resolved.*We checked your attendance record/);
  assert.doesNotMatch(visibleIssue, /Private operator-only note/);
  assert.match((await page(operator, '/pilot?status=resolved')).html, /Private operator-only note/);
  const issueAlert = alerts(cancelJob, 'issue-resolved');
  assert.equal(issueAlert.length, 1);
  assert.equal((await openAlert(ravi, issueAlert[0].id)).location, '/issues#issue-' + issue);
  assert.equal((await openAlert(meera, issueAlert[0].id)).status, 404);
  assert.doesNotMatch(JSON.stringify((await messages(ravi, cancelJob)).messages), /Confidential reporter detail|Private operator-only note/);
  console.log('PASS issue reports and resolutions are reporter-scoped, and internal notes remain operator-only');

}

try {
  await verify();
} catch (error) {
  console.error(serverLog);
  throw error;
} finally {
  await stop();
  await rm(directory, { recursive: true, force: true });
}
