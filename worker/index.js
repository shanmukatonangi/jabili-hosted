import { handleAPI } from './backend.js';
import assets from './assets.js';
import { handleDataBridge } from './data-bridge.js';

const aliases = { '/': '/index.html', '/admin': '/admin.html', '/kitchen': '/kitchen.html', '/tables': '/tables.html', '/staff': '/staff.html' };
export default {
  async fetch(request, env) {
    try {
      const bridge = await handleDataBridge(request,env);
      if(bridge) return secure(bridge);
      const api = await handleAPI(request, env);
      if (api) return secure(api);
      if (!['GET', 'HEAD'].includes(request.method)) return secure(Response.json({error:'Method not allowed'}, {status:405}));
      const url = new URL(request.url);
      let asset = assets[aliases[url.pathname] || url.pathname];
      if (asset?.alias) asset = assets[asset.alias];
      if (!asset) return secure(new Response('Not found', {status:404}));
      const body = asset.text ?? Uint8Array.from(atob(asset.data), c => c.charCodeAt(0));
      return secure(new Response(request.method === 'HEAD' ? null : body, {headers:{'Content-Type':asset.type, 'Cache-Control':asset.type.startsWith('image/')?'public,max-age=86400':'no-store'}}));
    } catch (error) {
      console.error('Request failed', error?.message);
      return secure(Response.json({error:'Service unavailable. Please retry.'}, {status:503}));
    }
  }
};
function secure(response) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Referrer-Policy','no-referrer');
  headers.set('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:");
  return new Response(response.body,{status:response.status,headers});
}
