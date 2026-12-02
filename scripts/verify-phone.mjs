import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { request as forward } from 'node:http';
import { createServer } from 'node:https';
import { createServer as socketServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const temporary = await mkdtemp(join(tmpdir(), 'crewlocal-phone-'));
const dbFile = join(temporary, 'pilot.sqlite');
const backupFile = join(temporary, 'backup.sqlite');
const restoredFile = join(temporary, 'restored.sqlite');
const password = randomBytes(18).toString('hex');
const invite = randomBytes(18).toString('hex');
const host = '127.0.0.1';
const socket = socketServer().listen(0, host);
await once(socket, 'listening');
const appPort = socket.address().port;
await new Promise(resolve => socket.close(resolve));
let browser, proxy, app;
let logs = '';
let origin;
let env;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { ...options, encoding: 'utf8' });
  assert.equal(result.status, 0, 'A verification setup command failed: ' + args[0]);
}

async function start(file = dbFile) {
  app = spawn(process.execPath, ['scripts/start-pilot.mjs'], { env: { ...env, CREWLOCAL_DB: file } });
  app.stdout.on('data', output => { logs += output; });
  app.stderr.on('data', output => { logs += output; });
  for (let attempt = 0; attempt < 80 && app.exitCode === null; attempt++) {
    try {
      const response = await fetch('http://' + host + ':' + appPort + '/api/health');
      if (response.ok) {
        assert.deepEqual(await response.json(), { status: 'ok' });
        return;
      }
    } catch {}
    await delay(125);
  }
  throw new Error('The local production server did not become ready.');
}

async function stop() {
  if (!app || app.exitCode !== null || app.signalCode !== null) return;
  const exited = once(app, 'exit');
  app.kill('SIGTERM');
  await exited;
}

function database(file, operation, writable = false) {
  const connection = new DatabaseSync(file, { readOnly: !writable });
  try {
    connection.exec('PRAGMA busy_timeout = 5000');
    return operation(connection);
  } finally {
    connection.close();
  }
}

async function narrow(page) {
  const width = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    controls: [...document.querySelectorAll('main button, main input, main select, main textarea')]
      .filter(control => control.getClientRects().length > 0)
      .filter(control => { const { left, right } = control.getBoundingClientRect(); return left < -1 || right > innerWidth + 1; })
      .map(control => control.getAttribute('name') || control.textContent.trim()),
  }));
  assert.equal(width.document, width.viewport, 'Page overflows at ' + new URL(page.url()).pathname);
  assert.deepEqual(width.controls, [], 'Form controls clip at ' + new URL(page.url()).pathname);
}
const card = (page, title) => page.locator('article.card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const visible = async locator => locator.first().waitFor({ state: 'visible' });

async function click(button, page) {
  await button.click();
  await page.waitForLoadState('domcontentloaded');
}

async function submitPage(button, page) {
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), button.click()]);
  const error = page.locator('main .alert[role=alert]');
  if (await error.count()) throw new Error('The operator form reported an error: ' + await error.first().innerText());
}

async function account(name, role, { existing = false, invalid = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, ignoreHTTPSErrors: true,
  });
  const page = await context.newPage();
  const email = name.toLowerCase().replaceAll(' ', '.') + '@example.test';
  if (!existing) {
    await page.goto(origin + '/sign-up');
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.getByLabel('Name', { exact: true }).fill(name);
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password', { exact: false }).first().fill(password);
      await page.getByLabel('Account type').selectOption(role);
      await page.getByLabel('Pilot invite code').fill(invalid ? 'wrong-invite' : invite);
      await narrow(page);
      const [result] = await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/api/account') && response.request().method() === 'POST'),
        page.getByRole('button', { name: 'Create account' }).click(),
      ]);
      assert.equal(result.status(), 303, 'Signup POST should redirect');
      await page.waitForURL(url => url.pathname === '/sign-in' || url.searchParams.has('error'));
      const error = await page.locator('.alert[role=alert]').textContent({ timeout: 1000 }).catch(() => '');
      if (error.includes('Too many attempts')) {
        await delay(10_300);
        continue;
      }
      if (invalid) {
        assert.match(error, /valid pilot invite/i);
        await context.close();
        return;
      }
      assert.equal(new URL(page.url()).pathname, '/sign-in');
      break;
    }
  } else await page.goto(origin + '/sign-in');
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await click(page.getByRole('button', { name: 'Sign in' }), page);
    if (new URL(page.url()).pathname === '/') break;
    const error = await page.locator('.alert[role=alert]').textContent({ timeout: 1000 }).catch(() => '');
    assert.match(error, /Too many attempts/);
    await delay(10_300);
  }
  assert.equal(new URL(page.url()).pathname, '/');
  const cookies = await context.cookies();
  assert.ok(cookies.some(cookie => cookie.name.includes('session_token') && cookie.secure && cookie.httpOnly));
  await narrow(page);
  if (role === 'Worker') {
    await click(page.getByRole('link', { name: 'My profile' }), page);
    await page.getByLabel('Primary work area').fill('Sakchi');
    await click(page.getByRole('button', { name: 'Save profile' }), page);
    await visible(page.getByText(/Profile saved/));
  }
  return { page, context, name };
}

async function post(customer, title, shifts) {
  const { page } = customer;
  await page.goto(origin + '/post');
  await page.getByLabel('Job title').fill(title);
  await page.getByLabel('Description', { exact: true }).fill('Pilot phone verification for ' + title);
  await page.getByLabel('Area in Jamshedpur').fill('Sakchi');
  const shiftBoxes = page.locator('fieldset.staffing-box');
  if (shifts.length > 1 || shifts[0].roles.length > 1) await page.getByRole('button', { name: 'Add roles or shifts' }).click();
  for (const [index, item] of shifts.entries()) {
    if (index) await page.getByRole('button', { name: 'Add another shift' }).click();
    const box = shiftBoxes.nth(index);
    if (item.name) await box.getByLabel('Shift name (optional)').fill(item.name);
    await box.getByLabel('Shift start (IST)').fill(item.starts);
    await box.getByLabel('Shift end (IST)').fill(item.ends);
    for (const [roleIndex, role] of item.roles.entries()) {
      if (roleIndex) await box.getByRole('button', { name: 'Add role to this shift' }).click();
      if (role.name) await box.getByLabel('Role name').nth(roleIndex).fill(role.name);
      await box.getByLabel('Pay per worker (INR)').nth(roleIndex).fill(role.pay);
    }
  }
  await visible(page.getByText('Estimated total', { exact: true }));
  await narrow(page);
  await click(page.getByRole('button', { name: 'Submit for review' }), page);
  await visible(card(page, title).getByText('Awaiting review', { exact: true }));
}

async function approve(operator, title) {
  const { page } = operator;
  await page.goto(origin + '/pilot');
  const pending = page.locator('#review article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await narrow(page);
  await click(pending.getByRole('button', { name: 'Save decision' }), page);
  assert.equal(await pending.count(), 0);
}

function roleCard(page, title, roleName, shiftName) {
  const job = card(page, title);
  const shifts = job.locator('section.shift-group').filter({ has: page.getByRole('heading', { name: shiftName, exact: true }) });
  return shifts.locator('.role-group').filter({ has: page.getByRole('heading', { name: roleName, exact: true }) });
}

async function fillSlot(worker, operator, title, roleName, shiftName = 'Shift') {
  const page = worker.page;
  await page.goto(origin + '/');
  await click(roleCard(page, title, roleName, shiftName).getByRole('button', { name: 'I’m interested' }), page);
  await operator.page.goto(origin + '/');
  const applicant = roleCard(operator.page, title, roleName, shiftName).locator('.applicant').filter({ hasText: worker.name });
  await click(applicant.getByRole('button', { name: 'Offer slot' }), operator.page);
  await click(page.getByRole('link', { name: /^Notifications/ }), page);
  const offer = page.locator('.notification-item').filter({ hasText: title }).filter({ hasText: roleName }).filter({ hasText: 'Offer received' }).first();
  await click(offer.getByRole('link', { name: 'View offer' }), page);
  await page.waitForURL('**/?view=applications#assignment-*');
  assert.ok(await page.locator(new URL(page.url()).hash).getByRole('button', { name: 'Accept offer' }).isVisible());
  await narrow(page);
  await click(page.locator(new URL(page.url()).hash).getByRole('button', { name: 'Accept offer' }), page);
  await visible(roleCard(page, title, roleName, shiftName).getByText('Confirmed', { exact: true }));
}

async function roomFromAlert(person, title) {
  await person.page.goto(origin + '/notifications');
  const alert = person.page.locator('.notification-item').filter({ hasText: title })
    .filter({ hasText: /Job room ready|You can join the job room/ }).first();
  await click(alert.getByRole('link', { name: 'Open job room' }), person.page);
  await person.page.waitForURL('**/rooms/*');
  await narrow(person.page);
  return new URL(person.page.url()).pathname;
}

async function finish(operator, customer, worker, title, room) {
  const job = Number(room.split('/').at(-1));
  const { page } = operator;
  const ist = minutes => new Date(Date.now() + (330 + minutes) * 60_000).toISOString().slice(0, 16);
  // Advance the scheduled window only in this disposable fixture. Production server time still gates each action.
  database(dbFile, connection => connection.prepare('UPDATE shifts SET starts = ?, ends = ? WHERE job = ?').run(ist(-60), ist(-2), job), true);
  await page.goto(origin + '/');
  await click(card(page, title).getByRole('link', { name: 'Manage attendance' }), page);
  await page.waitForURL('**/attendance/' + job);
  await visible(page.getByRole('button', { name: 'Check in', exact: true }));
  await narrow(page);
  while (await page.getByRole('button', { name: 'Check in', exact: true }).count()) {
    const assignment = page.locator('.attendance-assignment').filter({ has: page.getByRole('button', { name: 'Check in', exact: true }) }).first();
    await submitPage(assignment.getByRole('button', { name: 'Check in', exact: true }), page);
    await submitPage(page.getByRole('button', { name: 'Check out', exact: true }).first(), page);
  }
  while (await page.getByRole('button', { name: 'Close shift', exact: true }).count()) {
    await submitPage(page.getByRole('button', { name: 'Close shift', exact: true }).first(), page);
  }
  await visible(page.getByText('Completed', { exact: true }));
  await page.goto(origin + '/');
  await click(card(page, title).getByRole('link', { name: 'Review settlement' }), page);
  await narrow(page);
  await submitPage(page.getByRole('button', { name: 'Finalize settlement' }), page);
  const receipt = page.locator('details').filter({ has: page.getByText('Record customer receipt', { exact: true }) });
  await receipt.locator('summary').click();
  await receipt.getByLabel('Amount (INR)').fill('100');
  await receipt.getByLabel('Reference (optional)').fill('Phone drill receipt');
  await narrow(page);
  await submitPage(receipt.getByRole('button', { name: 'Record payment' }), page);
  await visible(page.getByText('Reference Phone drill receipt'));
  const group = page.locator('section.shift-group').filter({ has: page.getByRole('heading', { name: worker.name, exact: true }) });
  const payout = group.locator('details').filter({ has: page.getByText('Record worker payout', { exact: true }) }).first();
  await payout.locator('summary').click();
  await payout.getByLabel('Amount (INR)').fill('50');
  await payout.getByLabel('Reference (optional)').fill('Private phone drill payout');
  await narrow(page);
  await submitPage(payout.getByRole('button', { name: 'Record payment' }), page);
  await visible(page.getByText('Reference Private phone drill payout'));
  await customer.page.goto(origin + '/');
  await click(card(customer.page, title).getByRole('link', { name: 'View bill' }), customer.page);
  await visible(customer.page.getByText('Reference Phone drill receipt'));
  await narrow(customer.page);
  await worker.page.goto(origin + '/?view=applications');
  await click(card(worker.page, title).getByRole('link', { name: 'View my payouts' }), worker.page);
  await visible(worker.page.getByRole('heading', { name: 'My payouts', exact: true }));
  await visible(worker.page.getByText('Partially paid', { exact: true }));
  assert.doesNotMatch(await worker.page.locator('main').innerText(), /Phone drill receipt|Private phone drill payout/);
  await narrow(worker.page);
  return job;
}

try {
  const certificate = join(temporary, 'localhost.pem');
  const key = join(temporary, 'localhost.key');
  run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', certificate]);
  proxy = createServer({ cert: await readFile(certificate), key: await readFile(key) }, (req, res) => {
    const upstream = forward({
      hostname: host, port: appPort, path: req.url, method: req.method,
      headers: { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host },
    }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => res.writeHead(503).end());
    req.pipe(upstream);
  }).listen(0, host);
  await once(proxy, 'listening');
  origin = 'https://' + host + ':' + proxy.address().port;
  const secret = randomBytes(32).toString('hex');
  env = { ...process.env, PORT: String(appPort), NODE_ENV: 'production', BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: secret, CREWLOCAL_DB: dbFile, CREWLOCAL_PILOT_MODE: '1',
    CREWLOCAL_PILOT_INVITE_CODE: invite, CREWLOCAL_OPERATOR_FEE_INR: '25.50', CREWLOCAL_DEPLOYMENT: 'pilot' };
  for (const [setting, value] of [
    ['BETTER_AUTH_SECRET', ''], ['BETTER_AUTH_URL', 'http://127.0.0.1'], ['CREWLOCAL_PILOT_MODE', '0'],
    ['CREWLOCAL_PILOT_INVITE_CODE', ''], ['CREWLOCAL_DB', 'data/relative.sqlite'],
  ]) {
    const result = spawnSync(process.execPath, ['scripts/start-pilot.mjs'], { env: { ...env, [setting]: value }, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.doesNotMatch((result.stdout || '') + (result.stderr || ''), new RegExp(secret + '|' + invite));
  }
  run(process.execPath, ['scripts/database.mjs', 'migrate', '--pilot'], { env });
  await start();
  const tables = ['user', 'jobs', 'applications', 'rooms', 'settlements', 'settlement_payments', 'job_issues'];
  database(dbFile, connection => {
    for (const table of tables) assert.equal(connection.prepare('SELECT COUNT(*) AS count FROM ' + table).get().count, 0);
  });
  run(process.execPath, ['scripts/create-operator.mjs', 'Phone Operator', 'phone.operator@example.test'], { env, input: password + '\n' });
  browser = await chromium.launch({ executablePath: process.env.CREWLOCAL_CHROMIUM || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
  console.log('Local Next.js production pilot at ' + origin + ' (loopback TLS proxy; 360 × 800 Chromium touch viewport).');
  await account('Uninvited Worker', 'Worker', { invalid: true });
  const operator = await account('Phone Operator', 'Operator', { existing: true });
  const customer = await account('Phone Customer', 'Customer');
  const ravi = await account('Phone Ravi', 'Worker');
  const priya = await account('Phone Priya', 'Worker');
  const meera = await account('Phone Meera', 'Worker');
  assert.equal((await ravi.page.goto(origin + '/pilot')).status(), 404);
  await visible(ravi.page.getByRole('heading', { name: 'Pilot desk unavailable' }));
  const forbidden = await ravi.context.request.post(origin + '/api/pilot', { headers: { origin }, form: { action: 'review', job: '1' } });
  assert.equal(forbidden.status(), 403);
  const health = await customer.context.request.get(origin + '/api/health');
  assert.deepEqual(await health.json(), { status: 'ok' });
  assert.match(health.headers()['cache-control'], /no-store/);
  console.log('PASS clean database, CLI provisioning, HTTPS secure cookies, invite enforcement, operator access and minimal readiness');

  const delivery = 'Unload a Sakchi delivery';
  await post(customer, delivery, [{ starts: '2035-01-08T08:00', ends: '2035-01-08T11:00', roles: [{ pay: '600' }] }]);
  await ravi.page.goto(origin + '/');
  assert.equal(await card(ravi.page, delivery).count(), 0);
  await approve(operator, delivery);
  await fillSlot(ravi, operator, delivery, 'Crew member');
  const deliveryRoom = await roomFromAlert(ravi, delivery);
  const deliveryJob = await finish(operator, customer, ravi, delivery, deliveryRoom);
  console.log('PASS one-worker delivery from invite signup to approval, offer alert, private room, attendance and recorded settlement');

  const event = 'Stage a two-shift Jamshedpur event';
  await post(customer, event, [
    { name: 'Morning', starts: '2035-01-09T08:00', ends: '2035-01-09T11:00', roles: [{ name: 'Loader', pay: '750' }, { name: 'Supervisor', pay: '950' }] },
    { name: 'Afternoon', starts: '2035-01-09T11:00', ends: '2035-01-09T15:00', roles: [{ name: 'Event crew', pay: '800' }] },
  ]);
  await approve(operator, event);
  await fillSlot(ravi, operator, event, 'Loader', 'Morning');
  await fillSlot(priya, operator, event, 'Supervisor', 'Morning');
  await fillSlot(ravi, operator, event, 'Event crew', 'Afternoon');
  const room = await roomFromAlert(priya, event);
  const conversation = 'Meet the operator at the listed location.';
  await operator.page.goto(origin + room);
  await operator.page.getByLabel('Message', { exact: true }).fill(conversation);
  await operator.page.getByRole('button', { name: 'Send message' }).click();
  await visible(priya.page.getByText(conversation, { exact: true }));

  await priya.page.goto(origin + '/?view=applications');
  const supervisor = roleCard(priya.page, event, 'Supervisor', 'Morning');
  await supervisor.getByText('Withdraw from assignment', { exact: true }).click();
  await click(supervisor.getByRole('button', { name: 'Confirm withdrawal' }), priya.page);
  await visible(supervisor.getByText('Withdrawn', { exact: true }));
  assert.equal((await priya.page.goto(origin + room)).status(), 404);
  assert.equal((await meera.context.request.get(origin + '/api' + room + '/messages')).status(), 404);
  await fillSlot(meera, operator, event, 'Supervisor', 'Morning');
  assert.equal(await roomFromAlert(meera, event), room);
  await visible(meera.page.getByText(conversation, { exact: true }));
  assert.equal((await ravi.page.goto(origin + room)).status(), 200);
  const eventJob = await finish(operator, customer, meera, event, room);
  console.log('PASS multi-role, two-shift booking; withdrawal revokes room access and the confirmed replacement joins the same conversation before closeout');

  await stop();
  await start();
  assert.equal((await ravi.page.goto(origin + deliveryRoom)).status(), 200);
  await customer.page.goto(origin + '/settlements/' + deliveryJob);
  await visible(customer.page.getByText('Reference Phone drill receipt'));
  run(process.execPath, ['scripts/database.mjs', 'backup', backupFile], { env });
  run(process.execPath, ['scripts/database.mjs', 'restore', backupFile, restoredFile], { env });
  const describe = file => database(file, connection => ({
    jobs: connection.prepare('SELECT id,title,review_status FROM jobs ORDER BY id').all(),
    rooms: connection.prepare('SELECT * FROM rooms ORDER BY job').all(),
    settlements: connection.prepare('SELECT job,finalTotal FROM settlements ORDER BY job').all(),
    payments: connection.prepare('SELECT job,amount FROM settlement_payments ORDER BY id').all(),
  }));
  assert.deepEqual(describe(restoredFile), describe(dbFile));
  await stop();
  await start(restoredFile);
  assert.equal((await meera.page.goto(origin + room)).status(), 200);
  await visible(meera.page.getByText(conversation, { exact: true }));
  await customer.page.goto(origin + '/settlements/' + eventJob);
  await visible(customer.page.getByText('Reference Phone drill receipt'));
  assert.doesNotMatch(logs, new RegExp(secret + '|' + invite + '|' + password));
  console.log('PASS restart and online backup restored into a separate SQLite database preserve bookings, original room links, chat and settlements');
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  if (browser) await browser.close();
  await stop();
  if (proxy) await new Promise(resolve => proxy.close(resolve));
  await rm(temporary, { recursive: true, force: true });
}
