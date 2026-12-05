'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');
var os = require('os');
var crypto = require('crypto');

var PORT = process.env.PORT || 8080;
var ROOT = __dirname;

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

function handler(req, res) {
  var urlPath;
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (e) {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  if (urlPath === '/' || urlPath === '') urlPath = '/index.html';
  var filePath = path.normalize(path.join(ROOT, urlPath));
  if (filePath.indexOf(ROOT) !== 0) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(filePath, function (err, st) {
    if (!err && st.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    fs.readFile(filePath, function (err2, data) {
      if (err2) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache'
      });
      res.end(data);
    });
  });
}

module.exports = { handler: handler, setupWs: setupWs };

/* ---------- multiplayer WebSocket relay (no dependencies) ---------- */
var WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
var wsClients = [];
var wsNextId = 1;
var matchActive = false;

function wsSendRaw(sock, opcode, payload) {
  var len = payload.length;
  var header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode; header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode; header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode; header[1] = 127;
    header.writeUInt32BE(0, 2); header.writeUInt32BE(len, 6);
  }
  try { sock.write(Buffer.concat([header, payload])); } catch (e) {}
}
function wsSend(sock, obj) {
  wsSendRaw(sock, 1, Buffer.from(JSON.stringify(obj), 'utf8'));
}
function wsBroadcast(obj, exceptId) {
  for (var i = 0; i < wsClients.length; i++) {
    if (exceptId !== undefined && wsClients[i].id === exceptId) continue;
    wsSend(wsClients[i].sock, obj);
  }
}
function wsLobby() {
  return {
    t: 'lobby',
    players: wsClients.filter(function (c) { return !c.spectating; }).map(function (c) {
      return { id: c.id, name: c.name };
    })
  };
}
function wsMaybeStart() {
  var active = wsClients.filter(function (c) { return !c.spectating; });
  if (matchActive || active.length < 2) return;
  matchActive = true;
  var seed = Math.floor(Math.random() * 1e9);
  setTimeout(function () {
    var cur = wsClients.filter(function (c) { return !c.spectating; });
    if (cur.length < 2) { matchActive = false; wsBroadcast(wsLobby()); return; }
    var roster = cur.map(function (c, i) {
      var a = (i / cur.length) * Math.PI * 2;
      return { id: c.id, name: c.name, x: Math.round(Math.cos(a) * 120 * 10) / 10, z: Math.round(Math.sin(a) * 120 * 10) / 10 };
    });
    wsBroadcast({ t: 'start', seed: seed, players: roster });
  }, 4000);
}
function wsRemove(client) {
  var i = wsClients.indexOf(client);
  if (i < 0) return;
  wsClients.splice(i, 1);
  wsBroadcast({ t: 'leave', id: client.id });
  if (wsClients.filter(function (c) { return !c.spectating; }).length < 2) matchActive = false;
  wsBroadcast(wsLobby());
}
function wsOnMsg(client, m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'join') {
    if (typeof m.name === 'string' && m.name.length) client.name = m.name.slice(0, 12);
    client.spectating = false;
    wsSend(client.sock, { t: 'welcome', id: client.id, name: client.name });
    wsBroadcast(wsLobby());
    wsMaybeStart();
  } else if (m.t === 'state') {
    wsBroadcast({ t: 'state', id: client.id, x: +m.x || 0, z: +m.z || 0, yaw: +m.yaw || 0, y: +m.y || 0, ch: m.ch ? 1 : 0, kn: m.kn ? 1 : 0, mv: !!m.mv, hp: +m.hp || 0 }, client.id);
  } else if (m.t === 'shot') {
    wsBroadcast({ t: 'shot', id: client.id, x: +m.x || 0, z: +m.z || 0, yaw: +m.yaw || 0, w: String(m.w || 'pistol').slice(0, 10) }, client.id);
  } else if (m.t === 'hit') {
    for (var i = 0; i < wsClients.length; i++) {
      if (wsClients[i].id === m.to) {
        wsSend(wsClients[i].sock, { t: 'hit', from: client.id, to: m.to, dmg: Math.min(100, +m.dmg || 0), h: m.h ? 1 : 0 });
        break;
      }
    }
  } else if (m.t === 'knock') {
    wsBroadcast({ t: 'knock', id: client.id, by: m.by | 0 });
  } else if (m.t === 'revive') {
    for (var ri = 0; ri < wsClients.length; ri++) {
      if (wsClients[ri].id === m.to) {
        wsSend(wsClients[ri].sock, { t: 'revived', by: client.id, to: m.to });
        break;
      }
    }
  } else if (m.t === 'loot') {
    wsBroadcast({ t: 'loot', i: m.i | 0 }, client.id);
  } else if (m.t === 'dead') {
    client.spectating = true;
    wsBroadcast({ t: 'dead', id: client.id, by: m.by | 0 }, client.id);
    if (wsClients.filter(function (c) { return !c.spectating; }).length <= 1) {
      matchActive = false;
      wsBroadcast(wsLobby());
    }
  }
}
function wsParse(buf) {
  if (buf.length < 2) return null;
  var opcode = buf[0] & 0x0f;
  var masked = (buf[1] & 0x80) !== 0;
  var len = buf[1] & 0x7f;
  var off = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2); off = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    len = buf.readUInt32BE(2) * 4294967296 + buf.readUInt32BE(6);
    off = 10;
  }
  if (len > 1048576) return null;
  var maskKey = null;
  if (masked) {
    if (buf.length < off + 4) return null;
    maskKey = buf.slice(off, off + 4);
    off += 4;
  }
  if (buf.length < off + len) return null;
  var payload = buf.slice(off, off + len);
  if (masked) {
    var un = Buffer.alloc(len);
    for (var i = 0; i < len; i++) un[i] = payload[i] ^ maskKey[i % 4];
    payload = un;
  }
  return { opcode: opcode, payload: payload, total: off + len };
}
function setupWs(server) {
  server.on('upgrade', function (req, sock) {
    var key = req.headers['sec-websocket-key'];
    if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') { sock.destroy(); return; }
    var accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    var client = { sock: sock, id: wsNextId++, name: 'Player ' + wsNextId, buf: Buffer.alloc(0), spectating: false };
    wsClients.push(client);
    wsSend(sock, { t: 'welcome', id: client.id, name: client.name });
    wsBroadcast(wsLobby());
    wsMaybeStart();
    sock.on('data', function (d) {
      client.buf = Buffer.concat([client.buf, d]);
      for (;;) {
        var f = wsParse(client.buf);
        if (!f) break;
        client.buf = client.buf.slice(f.total);
        if (f.opcode === 8) { try { sock.end(); } catch (e) {} wsRemove(client); return; }
        else if (f.opcode === 9) wsSendRaw(sock, 10, f.payload);
        else if (f.opcode === 1) {
          var m;
          try { m = JSON.parse(f.payload.toString('utf8')); } catch (e) { continue; }
          wsOnMsg(client, m);
        }
      }
    });
    sock.on('close', function () { wsRemove(client); });
    sock.on('error', function () { wsRemove(client); });
  });
}

if (require.main !== module) return;

var server = http.createServer(handler);
setupWs(server);
server.on('error', function (err) {
  if (err && err.code === 'EADDRINUSE') {
    console.log('');
    console.log('  Port ' + PORT + ' already ekti app use korche!');
    console.log('  Onno port diye chalate:  node server.js er bodole');
    console.log('    Windows CMD:  set PORT=9090 && node server.js');
    console.log('');
    process.exit(1);
  }
  throw err;
});
server.listen(PORT, '0.0.0.0', function () {
  var lines = [];
  lines.push('');
  lines.push('  ============================================');
  lines.push('   ZONE ROYALE - nijer server chalu hoyeche!');
  lines.push('  ============================================');
  lines.push('');
  lines.push('  Ei computer theke khelte:');
  lines.push('    http://localhost:' + PORT);
  lines.push('');
  var nets = os.networkInterfaces();
  var shownLan = false;
  for (var name in nets) {
    var addrs = nets[name];
    for (var i = 0; i < addrs.length; i++) {
      var a = addrs[i];
      if (a.family === 'IPv4' && !a.internal) {
        if (!shownLan) {
          lines.push('  Phone/Tab ek-i WiFi-e khelte:');
          shownLan = true;
        }
        lines.push('    http://' + a.address + ':' + PORT);
      }
    }
  }
  if (!shownLan) {
    lines.push('  (LAN address pawa gelo na - shudhu ei computer-e cholbe)');
  }
  lines.push('');
  lines.push('  Bandh korte: Ctrl + C chapun');
  lines.push('');
  console.log(lines.join('\n'));
});
