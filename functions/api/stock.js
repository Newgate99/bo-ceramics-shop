import { stock } from '../../lib/shop.js';
export const onRequestGet = ({ request, env }) => stock(request, env);
