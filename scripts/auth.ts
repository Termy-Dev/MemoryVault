import { initializeOwner } from '../lib/auth.ts';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--rotate')) throw new Error('Usage: npm run auth:init [-- --rotate]');
console.log(initializeOwner(args[0] === '--rotate'));
