import { stock } from '../lib/shop.js';
export const GET = request => stock(request, process.env);
