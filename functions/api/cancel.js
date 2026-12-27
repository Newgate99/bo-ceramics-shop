import { cancel } from '../../lib/shop.js';
export const onRequestPost = ({ request, env }) => cancel(request, env);
