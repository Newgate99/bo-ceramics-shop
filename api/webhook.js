import { webhook } from '../lib/shop.js';
export const POST = request => webhook(request, process.env);
