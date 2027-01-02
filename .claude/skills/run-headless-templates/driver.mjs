// Drives the running site in headless Chromium. Commands come from stdin, one
// per line; the first failure stops the run with exit code 1. See SKILL.md.
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const base = `http://localhost:${process.env.PORT || 3000}`;
const shots = process.env.SHOTS || '/tmp/shots';
const mockPort = process.env.MOCK_WIX_PORT || 4443;

// The repo pins its own Playwright, whose browser may not be downloaded.
const { chromium } = require('@playwright/test');
const executablePath = process.env.CHROMIUM || '/opt/pw-browsers/chromium';

const browser = await chromium.launch({
  executablePath,
  args: ['--no-sandbox', '--no-proxy-server', `--host-resolver-rules=MAP www.wixapis.com:443 127.0.0.1:${mockPort}`],
});
const context = await browser.newContext({
  ignoreHTTPSErrors: true,
  viewport: { width: 1280, height: 800 },
  timezoneId: 'UTC',
});
// Stock photos, the hero video and the favicon live on Wix and fakeimg.pl.
const grey = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="100%" height="100%" fill="#ccc"/></svg>';
await context.route(
  (url) =>
    !['localhost', 'www.wixapis.com'].includes(url.hostname) ||
    // next/image fetches the remote original from the server, which also fails.
    (url.pathname === '/_next/image' && /^https?:/.test(url.searchParams.get('url'))),
  (route) =>
    route.request().resourceType() === 'image'
      ? route.fulfill({ contentType: 'image/svg+xml', body: grey })
      : route.abort()
);
const page = await context.newPage();
page.setDefaultTimeout(20000);
const problems = [];
page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));

const testId = (id) => page.getByTestId(id);
const commands = {
  nav: (path) => page.goto(new URL(path || '/', base).href, { waitUntil: 'load' }),
  // Selectors are Playwright ones: css, text=..., or id:<data-testid>.
  wait: (selector) => locate(selector).first().waitFor(),
  click: (selector) => locate(selector).first().click(),
  text: async (selector) => console.log((await locate(selector || 'main').first().innerText()).trim()),
  url: () => console.log(page.url()),
  eval: async (code) => console.log(JSON.stringify(await page.evaluate(code))),
  viewport: (size) => {
    const [width, height] = size.split('x').map(Number);
    return page.setViewportSize({ width, height });
  },
  ss: async (name) => {
    mkdirSync(shots, { recursive: true });
    const path = resolve(shots, `${name || 'page'}.png`);
    await page.screenshot({ path });
    console.log(path);
  },
  // Fails if any page threw or any request got a 4xx/5xx.
  check: () => {
    if (problems.length) throw new Error(problems.join('\n'));
    console.log('no page errors');
  },
};
const locate = (selector) => (selector.startsWith('id:') ? testId(selector.slice(3)) : page.locator(selector));

let failed = false;
for await (const line of createInterface({ input: process.stdin })) {
  const [, name, rest] = line.trim().match(/^(\S*)\s*(.*)$/);
  if (!name || name.startsWith('#')) continue;
  console.log(`> ${line.trim()}`);
  try {
    if (!commands[name]) throw new Error(`unknown command; try ${Object.keys(commands).join(', ')}`);
    await commands[name](rest);
  } catch (error) {
    console.error(`FAILED at ${page.url()}: ${error.message}`);
    failed = true;
    break;
  }
}
await browser.close();
process.exitCode = failed ? 1 : 0;
