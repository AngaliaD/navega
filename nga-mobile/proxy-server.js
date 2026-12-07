/* NG.alive 移动端 —— 浏览器预览用本地代理
 * 作用：给 renderer.js 的 window.nga.fetch 提供 /proxy?url=... 端点
 * 加 NGA UA、转发 Cookie、绕 CORS、图片转 base64
 * 正式 APK 里走 Capacitor Http 原生请求，不需要这个服务。
 * 用法：node proxy-server.js  → http://localhost:8899
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, 'www');
const PORT = 8899;
const UA = 'NGA_WP_JW/(;WINDOWS)';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

function serve(urlPath, res) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/') rel = '/index.html';
  let file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('not found: ' + rel); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(buf);
  });
}

function proxy(req, res, target, raw) {
  const u = new URL(target);
  const cookie = (req.headers['x-nga-cookie'] || '');
  const headers = {
    'User-Agent': UA, 'X-User-Agent': UA, 'Referer': target,
    'Accept': '*/*', 'Accept-Language': 'zh-CN,zh;q=0.9'
  };
  if (cookie) headers['Cookie'] = cookie;
  const mod = u.protocol === 'https:' ? https : http;
  const r = mod.request(u, { method: 'GET', headers }, (up) => {
    const chunks = [];
    up.on('data', c => chunks.push(c));
    up.on('end', () => {
      const buf = Buffer.concat(chunks);
      const sc = up.headers['set-cookie'] || '';
      if (raw) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ ok: true, status: up.statusCode, b64: buf.toString('base64'), cookie: sc }));
      } else {
        // 尝试按 utf-8 解码；NGA 接口是 utf-8
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ ok: true, status: up.statusCode, body: buf.toString('utf8'), cookie: sc }));
      }
    });
  });
  r.on('error', e => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ ok: false, status: 0, body: '', error: String(e.message || e) }));
  });
  r.end();
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
    res.end(); return;
  }
  if (u.pathname === '/proxy') {
    let target = u.searchParams.get('url');
    if (!target) { res.writeHead(400); res.end('no url'); return; }
    /* 预览时 app 可能传相对路径（如 /thread.php?fid=-7）：补全成站内绝对地址，
       否则 new URL() 抛异常会把整个进程带崩 */
    if (target.startsWith('/')) target = 'https://bbs.nga.cn' + target;
    proxy(req, res, target, u.searchParams.get('raw') === '1');
    return;
  }
  serve(u.pathname, res);
}).listen(PORT, () => console.log('NG.alive mobile preview: http://localhost:' + PORT));
