// Prints a scrypt hash for DEMO_PASSWORD_HASH. Reads the password from stdin so it never lands in shell history.
import { hashPassword } from '../src/auth/password.ts';

let input = '';
for await (const chunk of process.stdin) input += chunk;
console.log(hashPassword(input.replace(/\r?\n$/, '')));
