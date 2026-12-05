'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');
var os = require('os');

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

module.exports = { handler: handler };

if (require.main !== module) return;

var server = http.createServer(handler);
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
