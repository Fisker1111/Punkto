import { handler } from './handler.js';
export default {
  async fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname;
    if (pathname === '/MCP' && ['GET', 'HEAD'].includes(request.method)) {
      return Response.redirect(new URL('/ai', request.url).href, 302);
    }
    if (pathname !== '/mcp') return Response.json({ error: 'not_found' }, { status: 404 });
    if (request.method !== 'POST') return Response.json({
      error: 'method_not_allowed',
      message: 'Punkto MCP speaks remote Streamable HTTP: send JSON-RPC 2.0 requests with POST.',
      allowed_method: 'POST',
      entrance: 'https://punkto.xyz/ai',
    }, { status: 405 });
    return handler(request, env, ctx);
  },
};
