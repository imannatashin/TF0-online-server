
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const rooms = new Map();

app.get('/', (_req, res) =>
  res.send('Team Fortress 0 room server is running.')
);

app.get('/health', (_req, res) =>
  res.json({ ok: true, rooms: rooms.size })
);

const makeCode = () =>
  crypto.randomBytes(3).toString('hex').toUpperCase();

function publicRoom(r) {
  return {
    code: r.code,
    host: r.host,
    players: [...r.players.values()].map(p => ({
      id: p.id,
      nick: p.nick
    })),
    max: r.max,
    started: r.started
  };
}

io.on('connection', socket => {

  socket.on('createRoom', ({ nick = 'Player', max = 8 } = {}) => {
    let code;
    do {
      code = makeCode();
    } while (rooms.has(code));

    const room = {
      code,
      host: socket.id,
      max: Math.max(2, Math.min(16, Number(max) || 8)),
      started: false,
      players: new Map()
    };

    room.players.set(socket.id, {
      id: socket.id,
      nick: String(nick).slice(0, 24)
    });

    rooms.set(code, room);
    socket.join(code);

    socket.emit('roomCreated', publicRoom(room));
    io.to(code).emit('roomUpdated', publicRoom(room));
  });

  socket.on('joinRoom', ({ code, nick = 'Player' } = {}) => {
    const r = rooms.get(
      String(code || '').trim().toUpperCase()
    );

    if (!r) {
      socket.emit('roomError', 'Room not found');
      return;
    }

    if (r.players.size >= r.max) {
      socket.emit('roomError', 'Room is full');
      return;
    }

    if (r.started) {
      socket.emit('roomError', 'Round already started');
      return;
    }

    r.players.set(socket.id, {
      id: socket.id,
      nick: String(nick).slice(0, 24)
    });

    socket.join(r.code);
    socket.emit('joinedRoom', publicRoom(r));
    io.to(r.code).emit('roomUpdated', publicRoom(r));
  });

  socket.on('startRound', () => {
    const r = [...rooms.values()].find(
      x => x.host === socket.id
    );

    if (!r) return;

    r.started = true;
    io.to(r.code).emit('roundStarted', publicRoom(r));
  });

  socket.on('gameState', data => {
    const r = [...rooms.values()].find(
      x => x.players.has(socket.id)
    );

    if (r && r.started) {
      socket.to(r.code).emit('gameState', {
        id: socket.id,
        data
      });
    }
  });

  socket.on('gameEvent', data => {
    const r = [...rooms.values()].find(
      x => x.players.has(socket.id)
    );

    if (r && r.started) {
      socket.to(r.code).emit('gameEvent', {
        id: socket.id,
        data
      });
    }
  });

  socket.on('disconnect', () => {
    for (const [code, r] of rooms) {
      if (!r.players.has(socket.id)) continue;

      r.players.delete(socket.id);

      if (r.host === socket.id) {
        r.host = r.players.keys().next().value;
      }

      if (!r.players.size) {
        rooms.delete(code);
      } else {
        io.to(code).emit('roomUpdated', publicRoom(r));
      }
    }
  });
});

const port = process.env.PORT || 3000;

server.listen(port, '0.0.0.0', () =>
  console.log(`TF0 server listening on ${port}`)
);
