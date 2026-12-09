// Renders the home-screen icon from public/favicon.svg, so the two never drift apart. Run after
// changing the favicon: node apps/web/scripts/brand-icons.mjs
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const pub = new URL('../public/', import.meta.url);
const svg = readFileSync(new URL('favicon.svg', pub), 'utf8')
  // Phones round a home-screen icon themselves, so the tile fills the square
  .replace('rx="14"', 'rx="0"')
  .replace('<svg ', '<svg width="180" height="180" ');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 180, height: 180 } });
await page.setContent(`<body style="margin:0">${svg}</body>`);
await page.screenshot({ path: new URL('apple-touch-icon.png', pub).pathname });
await browser.close();
