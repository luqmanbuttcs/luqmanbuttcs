// Shows README.md in light and dark at GitHub's README width: node preview.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const here = (p) => new URL(p, import.meta.url);
const port = Number(process.env.PORT ?? 4173);

async function page() {
  const readme = await readFile(here('../README.md'), 'utf8');
  const panel = (theme) => `<section class="${theme}"><h2>${theme}</h2><article>${readme
    .replace(/<source[^>]*>/g, '').replaceAll('-light.svg"', `-${theme}.svg"`)}</article></section>`;
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Profile preview</title><style>
    body{margin:0;font:16px/1.5 system-ui}section{padding:24px 16px}article{max-width:846px;margin:auto}h2{max-width:846px;margin:0 auto 16px}
    p{margin:0 0 16px}img{max-width:100%;vertical-align:middle}.light{background:#fff;color:#1f2328}.dark{background:#0d1117;color:#f0f6fc}
  </style>${panel('dark')}${panel('light')}`;
}

createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    const card = pathname.match(/^\/profile\/cards\/([a-z0-9-]+\.svg)$/);
    if (pathname === '/') res.writeHead(200, { 'content-type': 'text/html' }).end(await page());
    else if (card) res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' }).end(await readFile(here(`cards/${card[1]}`)));
    else res.writeHead(404).end('Not found');
  } catch (err) {
    res.writeHead(500).end(String(err.message));
  }
}).listen(port, '127.0.0.1', () => console.log(`Preview: http://localhost:${port}`));
