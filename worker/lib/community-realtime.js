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
      const accountId = String(request.headers.get('x-community-account-id') || url.searchParams.get('accountId') || '');
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(accountId)) {
        return Response.json({ ok: false, error: 'ACCOUNT_REQUIRED' }, { status: 403 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.serializeAttachment({ accountId });
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ accountId: String(new URL(request.url).searchParams.get('accountId') || '') });
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/revoke' && request.method === 'POST') {
      let payload;
      try { payload = await request.json(); }
      catch { return Response.json({ ok: false, error: 'INVALID_REVOCATION' }, { status: 400 }); }
      const accountId = payload && typeof payload.accountId === 'string' ? payload.accountId : '';
      let closed = 0;
      for (const socket of this.ctx.getWebSockets()) {
        try {
          const attachment = typeof socket.deserializeAttachment === 'function' ? socket.deserializeAttachment() : null;
          if (accountId && attachment?.accountId !== accountId) continue;
          socket.close(1008, 'Conversation access revoked');
          closed += 1;
        } catch {}
      }
      return Response.json({ ok: true, closed });
    }

    if (url.pathname === '/revoke' && request.method === 'POST') {
      let payload;
      try { payload = await request.json(); }
      catch { return Response.json({ ok: false, error: 'INVALID_REQUEST' }, { status: 400 }); }
      const accountId = String(payload?.accountId || '');
      let revoked = 0;
      for (const socket of this.ctx.getWebSockets()) {
        const attachment = socket.deserializeAttachment() || {};
        if (!accountId || attachment.accountId === accountId) {
          try { socket.close(4001, 'community access revoked'); } catch {}
          revoked += 1;
        }
      }
      return Response.json({ ok: true, revoked });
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
