import { getAuth, normalizeEmail } from '../lib/auth.mjs';
import { db } from '../lib/database.mjs';

try {
  const args = process.argv.slice(2);
  const first = args[0] === '--first';
  if (first) args.shift();
  const [suppliedName, suppliedEmail] = args;
  const name = suppliedName?.trim();
  const email = normalizeEmail(suppliedEmail || '');
  if (!name || name.length > 100 || !email || email.length > 254 || args.length !== 2) {
    throw new Error('Usage: npm run operator:create -- [--first] "Full Name" email@example.com (password on stdin)');
  }
  if (process.stdin.isTTY) throw new Error('Supply the password on stdin as described in the README.');
  process.stdin.setEncoding('utf8');
  let password = '';
  for await (const chunk of process.stdin) {
    password += chunk;
    if (password.length > 130) throw new Error('Use a password between 12 and 128 characters.');
  }
  password = password.replace(/\r?\n$/, '');
  if (password.length < 12 || password.length > 128) throw new Error('Use a password between 12 and 128 characters.');
  if (first && db().prepare("SELECT 1 FROM user WHERE role = 'Operator' LIMIT 1").get()) {
    console.log('An operator already exists. No account created.');
  } else {
    const result = await getAuth().api.signUpEmail({ body: { name, email, password, role: 'Operator' } });
    if (!db().prepare("SELECT 1 FROM user WHERE id = ? AND role = 'Operator'").get(result.user.id)) {
      throw new Error('That email already belongs to an account.');
    }
    console.log('Operator created. Sign in with the supplied email and password.');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Could not create operator.');
  process.exitCode = 1;
}
