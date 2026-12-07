/* 用 Edge headless 把 SVG 渲染成双端全部尺寸的 PNG（透明背景） */
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const GEN = __dirname;
const full = fs.readFileSync(path.join(GEN, 'icon-full.svg'), 'utf8');
const fg = fs.readFileSync(path.join(GEN, 'icon-fg.svg'), 'utf8');

/* Android 各密度：legacy launcher + round（48dp 基准）、adaptive 前景（108dp 基准） */
const ANDROID_DENSITIES = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
const DP = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const RES = path.join(GEN, '..', 'android', 'app', 'src', 'main', 'res');
/* 桌面：ICO 需要的尺寸 + 窗口图标 PNG */
const DESKTOP_SIZES = [256, 128, 64, 48, 32, 16];

async function renderPage(browser, svg, size) {
  const page = await browser.newPage();
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(
    `<html><body style="margin:0;padding:0;background:transparent;">
       <div style="width:${size}px;height:${size}px">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</div>
     </html>`,
    { waitUntil: 'load' }
  );
  await page.screenshot({
    path: null, // 占位：真实写盘在下面 renderOne
    omitBackground: true,
  }).catch(() => {});
  await page.close();
}

async function renderOne(browser, svg, size, outPath) {
  const page = await browser.newPage();
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(
    `<html><body style="margin:0;padding:0;background:transparent;">
       <div style="width:${size}px;height:${size}px">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</div>
     </html>`,
    { waitUntil: 'load' }
  );
  await page.screenshot({ path: outPath, omitBackground: true });
  await page.close();
  console.log('ok', outPath, size);
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: 'new',
    args: ['--no-sandbox', '--hide-scrollbars'],
  });

  /* Android legacy launcher（方形圆角）与 round（圆形裁切） */
  const roundWrap = (s) => `<div style="width:${s}px;height:${s}px;border-radius:50%;overflow:hidden">${full.replace('<svg ', `<svg width="${s}" height="${s}" `)}</div>`;
  for (const d of ANDROID_DENSITIES) {
    const px = 48 * DP[d];
    await renderOne(browser, full, px, path.join(RES, `mipmap-${d}`, 'ic_launcher.png'));
    const page = await browser.newPage();
    await page.setViewport({ width: px, height: px, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0;background:transparent">${roundWrap(px)}</body></html>`, { waitUntil: 'load' });
    await page.screenshot({ path: path.join(RES, `mipmap-${d}`, 'ic_launcher_round.png'), omitBackground: true });
    await page.close();
    console.log('ok round', d, px);
    /* adaptive 前景 */
    await renderOne(browser, fg, 108 * DP[d], path.join(RES, `mipmap-${d}`, 'ic_launcher_foreground.png'));
  }

  /* 桌面 PNG（窗口图标 + ICO 源） */
  const outDir = path.join(GEN, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  for (const s of DESKTOP_SIZES) await renderOne(browser, full, s, path.join(outDir, `navega-${s}.png`));
  /* 主图（预览用 512） */
  await renderOne(browser, full, 512, path.join(GEN, 'preview-512.png'));

  await browser.close();
  console.log('ALL DONE');
})();
