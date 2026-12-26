// Try the whole library on this computer, with sample books and no Google account: node dev/server.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from './fake-google.mjs';

const port = Number(process.env.PORT) || 8066;
const docs = fileURLToPath(new URL('../docs/', import.meta.url));
const { gs, post, state } = load();
gs.setup();
gs.set_('Подешавања', 2, 'Вредност', `http://localhost:${port}`);
const links = [
  ['На Дрини ћуприја', 'Иво Андрић', 'Роман'], ['Дервиш и смрт', 'Меша Селимовић', 'Роман'], ['Кратка повест времена', 'Стивен Хокинг', 'Наука']
].map(([title, author, category]) => title + ': ' + gs.addBook({ title, author, category, provider: 'Пример' }).link);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST') {
    let body = '';
    req.on('data', d => { body += d; }).on('end', () => {
      const { action, ...data } = JSON.parse(body), sent = state.mails.length;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(post(action, data)));
      state.mails.slice(sent).forEach(m => console.log(`\n--- email to ${m.to}: ${m.subject}\n${m.body}`));
    });
    return;
  }
  if (url.pathname === '/config.js') { res.setHeader('content-type', 'text/javascript'); return res.end("window.SAMIZDAT_API='/api';"); }
  let file = path.join(docs, decodeURIComponent(url.pathname));
  if (!file.startsWith(docs)) { res.statusCode = 404; return res.end(); }
  if (file.endsWith(path.sep)) file += 'index.html';
  fs.readFile(file, (err, data) => {
    if (err) { res.statusCode = 404; return res.end('404'); }
    res.setHeader('content-type', (types[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8');
    res.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log([`Catalogue: http://localhost:${port}/`, 'Cabinet tag: ' + gs.cabinetLink_(), ...links].join('\n')));
