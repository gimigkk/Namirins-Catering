import { startStack } from './stack.js';

export default async function globalSetup() {
  const { connection, stop } = await startStack();
  process.env.E2E_STACK = JSON.stringify(connection); // Workers are forked later and inherit it.
  return stop;
}
