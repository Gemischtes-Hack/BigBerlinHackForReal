import { readFileSync } from 'node:fs';
import { hashPassword } from '../src/auth/password.ts';

const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (!password) throw new Error('Supply the beta password on stdin.');
console.log(hashPassword(password));
