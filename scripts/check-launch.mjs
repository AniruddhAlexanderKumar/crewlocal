const target = process.argv[2];
const usage = 'Usage: npm run check:launch -- https://your-production-domain';
let origin;
try {
  origin = new URL(target);
  if (origin.protocol !== 'https:' || target !== origin.origin && target !== origin.origin + '/') throw new Error();
} catch {
  console.error(usage);
  process.exit(2);
}

const failed = [];
async function check(label, path, accept) {
  try {
    const response = await fetch(new URL(path, origin), {
      redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(15_000),
    });
    if (response.ok && await accept(response)) {
      console.log('PASS ' + label);
      return;
    }
  } catch {
    // Do not print response bodies or infrastructure details.
  }
  failed.push(label);
  console.error('FAIL ' + label);
}

await check('Public homepage responds', '/', async response => (await response.text()).includes('The Crew People'));
await check('Production database is ready', '/api/health', async response => (await response.json()).status === 'ok');
await check('First operator is provisioned', '/api/health', async response => (await response.json()).operatorExists === true);
await check('Phone signup is available', '/phone?mode=signup', async response => (await response.text()).includes('Sign up with phone'));
await check('Phone sign-in is available', '/phone', async response => (await response.text()).includes('Sign in with phone'));

console.log('Live SMS delivery and an operator-led booking require a separate smoke test.');
if (failed.length) process.exitCode = 1;
