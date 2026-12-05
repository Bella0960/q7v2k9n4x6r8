/**
 * Per-conversation WebSocket fan-out. The Worker validates MAO session,
 * community membership and conversation access before opening a socket.
 * This object only broadcasts events for its own conversation namespace.
 */
export class CommunityRealtime {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/connect' && request.method === 'GET') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('WebSocket upgrade required', { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/broadcast' && request.method === 'POST') {
      let payload;
      try { payload = await request.json(); }
      catch { return Response.json({ ok: false, error: 'INVALID_EVENT' }, { status: 400 }); }
      if (
        !payload ||
        payload.type !== 'message' ||
        typeof payload.conversationId !== 'string' ||
        !payload.conversationId ||
        !payload.message ||
        typeof payload.message.id !== 'string'
      ) {
        return Response.json({ ok: false, error: 'INVALID_EVENT' }, { status: 400 });
      }
      const serialized = JSON.stringify(payload);
      let delivered = 0;
      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.send(serialized);
          delivered += 1;
        } catch {
          // A closed socket is discarded by the Durable Object runtime.
        }
      }
      return Response.json({ ok: true, delivered });
    }

    return new Response('Not found', { status: 404 });
  }

  webSocketMessage(socket, message) {
    if (String(message) === 'ping') {
      try { socket.send(JSON.stringify({ type: 'pong' })); } catch {}
    }
  }

  webSocketClose() {}
  webSocketError() {}
}
