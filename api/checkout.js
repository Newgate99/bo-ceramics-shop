import { checkout } from '../lib/shop.js';
export const POST = request => checkout(request, process.env);
