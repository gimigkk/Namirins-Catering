import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';

// One cost for every account. A different one would reveal by response time who the account belongs to.
const COST = 10;

export const hashPassword = (password) => bcrypt.hash(password, COST);
export const unusablePasswordHash = () => hashPassword(randomUUID());
export const isOutdatedHash = (hash) => bcrypt.getRounds(hash) !== COST;

// Compared against when an account has no usable password, so a login takes equally long for every number.
export const UNUSABLE_HASH = bcrypt.hashSync(randomUUID(), COST);
