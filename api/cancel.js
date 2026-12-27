import { cancel } from '../lib/shop.js';
export const POST = request => cancel(request, process.env);
