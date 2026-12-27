import { webhook } from '../../lib/shop.js';
export const onRequestPost = ({ request, env }) => webhook(request, env);
