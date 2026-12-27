import { checkout } from '../../lib/shop.js';
export const onRequestPost = ({ request, env }) => checkout(request, env);
