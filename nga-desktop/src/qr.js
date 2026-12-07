/* 极简二维码生成器（字节模式，版本 1~6，纠错等级 M）
 * 只为了把帖子链接塞进转发图右上角：不依赖任何第三方库，也不联网。
 * 之所以自己写：qrcode 包只有 node 版，打包进 asar 还得带上 pngjs 等依赖，
 * 为一个 40 字符的链接不值当。
 * 导出：window.QrCode.make(text) -> {size, get(x,y)}；window.QrCode.toDataUrl(text, opt) */
(function (root) {
  'use strict';

  /* ---------- GF(256) ---------- */
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

  /* ---------- Reed-Solomon ---------- */
  function genPoly(n) {
    let g = [1];
    for (let i = 0; i < n; i++) {
      const ng = new Array(g.length + 1).fill(0);
      for (let k = 0; k < g.length; k++) {
        ng[k] ^= g[k];
        ng[k + 1] ^= mul(g[k], EXP[i]);
      }
      g = ng;
    }
    return g;
  }
  function eccBytes(data, n) {
    const g = genPoly(n);
    const buf = new Uint8Array(data.length + n);
    buf.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = buf[i];
      if (!coef) continue;
      for (let j = 0; j < g.length; j++) buf[i + j] ^= mul(g[j], coef);
    }
    return buf.slice(data.length);
  }

  /* ---------- 版本参数（纠错等级 M）---------- */
  /* [总码字, 数据码字, 每组数据码字, 组数, 每组纠错码字] */
  const VER = {
    1: { total: 26, data: 16, ecc: 10, blocks: 1, align: [] },
    2: { total: 44, data: 28, ecc: 16, blocks: 1, align: [6, 18] },
    3: { total: 70, data: 44, ecc: 26, blocks: 1, align: [6, 22] },
    4: { total: 100, data: 64, ecc: 18, blocks: 2, align: [6, 26] },
    5: { total: 134, data: 86, ecc: 24, blocks: 2, align: [6, 30] },
    6: { total: 172, data: 108, ecc: 16, blocks: 4, align: [6, 34] }
  };

  function toUtf8(str) {
    if (root.TextEncoder) return Array.from(new root.TextEncoder().encode(str));
    const out = [];
    for (const ch of unescape(encodeURIComponent(str))) out.push(ch.charCodeAt(0));
    return out;
  }

  /* 数据码字：模式 0100 + 长度(8bit) + 数据 + 终止符 + 补齐 */
  function dataBits(bytes, ver) {
    const cap = VER[ver].data;
    const bits = [];
    const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    push(4, 4);
    push(bytes.length, 8);
    bytes.forEach(b => push(b, 8));
    const maxBits = cap * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const words = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      words.push(b);
    }
    const pads = [0xec, 0x11];
    let k = 0;
    while (words.length < cap) words.push(pads[k++ % 2]);
    return words;
  }

  /* 分块 + 纠错 + 交织 */
  function codewords(words, ver) {
    const v = VER[ver];
    const per = v.data / v.blocks;          // 每组数据码字数（本表内都整除）
    const blocks = [];
    for (let b = 0; b < v.blocks; b++) {
      const dat = words.slice(b * per, b * per + per);
      blocks.push({ dat, ecc: eccBytes(dat, v.ecc) });
    }
    const out = [];
    for (let i = 0; i < per; i++) blocks.forEach(b => out.push(b.dat[i]));
    for (let i = 0; i < v.ecc; i++) blocks.forEach(b => out.push(b.ecc[i]));
    return out;
  }

  /* ---------- 矩阵 ---------- */
  function build(text) {
    const bytes = toUtf8(text);
    let ver = 0;
    for (let v = 1; v <= 6; v++) {
      const need = 4 + 8 + bytes.length * 8;
      if (need <= VER[v].data * 8) { ver = v; break; }
    }
    if (!ver) throw new Error('内容太长，二维码放不下');
    const size = 17 + ver * 4;
    const m = new Uint8Array(size * size);      // 1 = 黑
    const fixed = new Uint8Array(size * size);  // 1 = 功能模块
    const set = (x, y, dark) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      m[y * size + x] = dark ? 1 : 0;
      fixed[y * size + x] = 1;
    };
    const isFixed = (x, y) => x >= 0 && y >= 0 && x < size && y < size && fixed[y * size + x] === 1;

    /* 定位图案 + 分隔符 */
    const finder = (ox, oy) => {
      for (let y = -1; y <= 7; y++) {
        for (let x = -1; x <= 7; x++) {
          const xx = ox + x, yy = oy + y;
          if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
          const inRing = (x >= 0 && x <= 6 && (y === 0 || y === 6)) ||
            (y >= 0 && y <= 6 && (x === 0 || x === 6));
          const inCore = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          set(xx, yy, inRing || inCore);
        }
      }
    };
    finder(0, 0); finder(size - 7, 0); finder(0, size - 7);

    /* 定时图案 */
    for (let i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }

    /* 校正图案 */
    const al = VER[ver].align;
    for (let i = 0; i < al.length; i++) {
      for (let j = 0; j < al.length; j++) {
        const cx = al[i], cy = al[j];
        if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cy === 6 && cx === size - 7)) continue;
        for (let y = -2; y <= 2; y++) {
          for (let x = -2; x <= 2; x++) {
            const on = Math.max(Math.abs(x), Math.abs(y)) !== 1;
            set(cx + x, cy + y, on);
          }
        }
      }
    }

    /* 固定黑点 + 预留格式信息 */
    set(8, size - 8, true);
    for (let i = 0; i < 9; i++) { if (!isFixed(i, 8)) set(i, 8, false); if (!isFixed(8, i)) set(8, i, false); }
    for (let i = 0; i < 8; i++) { if (!isFixed(size - 1 - i, 8)) set(size - 1 - i, 8, false); if (!isFixed(8, size - 1 - i)) set(8, size - 1 - i, false); }

    /* 数据放置（右下角起，两列一组蛇形） */
    const cw = codewords(dataBits(bytes, ver), ver);
    let bitIdx = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (isFixed(x, y)) continue;
          let dark = 0;
          if (bitIdx < cw.length * 8) {
            const b = cw[bitIdx >> 3];
            dark = (b >> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          /* 掩码 0：(x+y) % 2 === 0 时取反，正好也把剩余位填成白 */
          if (((x + y) & 1) === 0) dark ^= 1;
          m[y * size + x] = dark;
        }
      }
    }

    /* 格式信息：纠错等级 M = 00，掩码 0 */
    let data = (0 << 3) | 0;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    const fmt = ((data << 10) | rem) ^ 0x5412;
    const bit = (i) => (fmt >> i) & 1;
    const pf = (x, y, v) => { m[y * size + x] = v ? 1 : 0; };
    /* 第一份：竖条（列 8）+ 横条（行 8） */
    for (let i = 0; i <= 5; i++) pf(8, i, bit(i));
    pf(8, 7, bit(6));
    pf(8, 8, bit(7));
    pf(7, 8, bit(8));
    for (let i = 9; i < 15; i++) pf(14 - i, 8, bit(i));
    /* 第二份：右下横条 + 左下竖条 */
    for (let i = 0; i < 8; i++) pf(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) pf(8, size - 15 + i, bit(i));
    /* 固定黑点 */
    pf(8, size - 8, 1);

    return {
      size,
      get: (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : m[y * size + x]),
      isFixed: (x, y) => isFixed(x, y)
    };
  }

  /* 画成 PNG dataURL，直接塞进 <img> */
  function toDataUrl(text, opt) {
    const o = opt || {};
    const scale = Math.max(2, Math.round(o.scale || 6));
    const quiet = o.quiet == null ? 2 : o.quiet;
    const q = build(text);
    const dim = (q.size + quiet * 2) * scale;
    const cv = document.createElement('canvas');
    cv.width = dim;
    cv.height = dim;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = o.light || '#ffffff';
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = o.dark || '#000000';
    for (let y = 0; y < q.size; y++) {
      for (let x = 0; x < q.size; x++) {
        if (q.get(x, y)) ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
      }
    }
    return cv.toDataURL('image/png');
  }

  root.QrCode = { make: build, toDataUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.QrCode;
})(typeof window !== 'undefined' ? window : globalThis);
