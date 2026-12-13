import { cancelRsvp, getRsvp, precheckProof, guestProof, postRsvp } from './rsvp.js';
import { adminRoute, getConfig } from './admin.js';
import { getOgImage, servePage } from './preview.js';
import { guestRundown } from './rundown.js';
import { boothRoute, gallery, photos } from './booth.js';

export { CheckinLog } from './checkin.js';
export { PhotoBooth } from './booth.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/rsvp') {
      if (request.method === 'GET') return getRsvp(request, env);
      if (request.method === 'POST') return postRsvp(request, env);
      if (request.method === 'DELETE') return cancelRsvp(request, env, ctx);
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, POST, DELETE' } });
    }
    if (url.pathname === '/api/config' && request.method === 'GET') return getConfig(request, env);
    if (url.pathname === '/api/proof/check' && request.method === 'POST') return precheckProof(request, env);
    if (url.pathname === '/api/proof' && request.method === 'POST') return guestProof(request, env);
    if (url.pathname === '/api/rundown' && request.method === 'POST') return guestRundown(request, env);
    if (url.pathname.startsWith('/api/admin/')) return adminRoute(request, env, ctx, url.pathname);
    if (url.pathname.startsWith('/api/booth/')) return boothRoute(request, env, ctx, url);
    if (url.pathname === '/api/galeri' && request.method === 'POST') return gallery(request, env, ctx);
    if (url.pathname.startsWith('/api/foto/') && request.method === 'GET') return photos(request, env, ctx, url.pathname);
    if (url.pathname.startsWith('/api/og/')) return getOgImage(env, url.pathname);
    if (url.pathname === '/') return servePage(request, env);
    if (url.pathname === '/remote') return Response.redirect(url.origin + '/photobooth?remote', 302); // photobooth remote, src/booth.js
    if (url.pathname === '/admin/photobooth' || url.pathname === '/admin/photobooth/') {
      const asset = new URL('/booth-controller', url); return env.ASSETS.fetch(new Request(asset, request));
    }
    if (url.pathname === '/camera' || url.pathname === '/camera/') {
      const asset = new URL('/camera-device', url); return env.ASSETS.fetch(new Request(asset, request));
    }
    // everything else is a static file from public/
    return env.ASSETS.fetch(request);
  },
};
