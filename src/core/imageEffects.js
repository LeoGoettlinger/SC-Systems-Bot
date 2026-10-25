const { createCanvas, loadImage } = require('@napi-rs/canvas');

async function loadAvatar(url, size = 256) {
  const img = await loadImage(url);
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);
  return { canvas, ctx, img };
}

function applyGreyscale(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) {
    const avg = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = avg;
  }
  ctx.putImageData(d, 0, 0);
}

function applyInvert(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i] = 255 - d.data[i];
    d.data[i + 1] = 255 - d.data[i + 1];
    d.data[i + 2] = 255 - d.data[i + 2];
  }
  ctx.putImageData(d, 0, 0);
}

function applySepia(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) {
    const r = d.data[i];
    const g = d.data[i + 1];
    const b = d.data[i + 2];
    d.data[i] = Math.min(255, r * 0.393 + g * 0.769 + b * 0.189);
    d.data[i + 1] = Math.min(255, r * 0.349 + g * 0.686 + b * 0.168);
    d.data[i + 2] = Math.min(255, r * 0.272 + g * 0.534 + b * 0.131);
  }
  ctx.putImageData(d, 0, 0);
}

function applyBrighten(ctx, w, h, amount = 30) {
  const d = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i] = Math.min(255, d.data[i] + amount);
    d.data[i + 1] = Math.min(255, d.data[i + 1] + amount);
    d.data[i + 2] = Math.min(255, d.data[i + 2] + amount);
  }
  ctx.putImageData(d, 0, 0);
}

function applyDarken(ctx, w, h, amount = 30) {
  applyBrighten(ctx, w, h, -amount);
}

function applyPixelate(ctx, w, h, block = 8) {
  const d = ctx.getImageData(0, 0, w, h);
  for (let y = 0; y < h; y += block) {
    for (let x = 0; x < w; x += block) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let dy = 0; dy < block && y + dy < h; dy++) {
        for (let dx = 0; dx < block && x + dx < w; dx++) {
          const i = ((y + dy) * w + (x + dx)) * 4;
          r += d.data[i];
          g += d.data[i + 1];
          b += d.data[i + 2];
          n++;
        }
      }
      r = Math.floor(r / n);
      g = Math.floor(g / n);
      b = Math.floor(b / n);
      for (let dy = 0; dy < block && y + dy < h; dy++) {
        for (let dx = 0; dx < block && x + dx < w; dx++) {
          const i = ((y + dy) * w + (x + dx)) * 4;
          d.data[i] = r;
          d.data[i + 1] = g;
          d.data[i + 2] = b;
        }
      }
    }
  }
  ctx.putImageData(d, 0, 0);
}

function applyBlur(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h);
  const out = new Uint8ClampedArray(d.data);
  const kernel = [1, 2, 1, 2, 4, 2, 1, 2, 1];
  const norm = 16;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        let ki = 0;
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            const i = ((y + ky) * w + (x + kx)) * 4 + c;
            sum += d.data[i] * kernel[ki++];
          }
        }
        out[(y * w + x) * 4 + c] = sum / norm;
      }
    }
  }
  ctx.putImageData(new ImageData(out, w, h), 0, 0);
}

const FILTERS = {
  greyscale: applyGreyscale,
  invert: applyInvert,
  sepia: applySepia,
  brighten: applyBrighten,
  darken: applyDarken,
  pixelate: (ctx, w, h) => applyPixelate(ctx, w, h, 10),
  blur: applyBlur,
};

async function renderFilter(name, avatarUrl) {
  const size = 512;
  const { canvas, ctx } = await loadAvatar(avatarUrl, size);
  const fn = FILTERS[name];
  if (!fn) throw new Error(`Unknown filter: ${name}`);
  fn(ctx, size, size);
  return canvas.toBuffer('image/png');
}

async function renderMeme(top, bottom, imageUrl) {
  const img = await loadImage(imageUrl);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  ctx.fillStyle = 'white';
  ctx.strokeStyle = 'black';
  ctx.textAlign = 'center';
  ctx.lineWidth = Math.max(4, Math.floor(img.width / 128));
  const fs = Math.floor(img.width / 10);
  ctx.font = `bold ${fs}px sans-serif`;
  const draw = (text, y) => {
    ctx.strokeText(text, img.width / 2, y);
    ctx.fillText(text, img.width / 2, y);
  };
  draw(top.toUpperCase(), fs + 10);
  draw(bottom.toUpperCase(), img.height - 20);
  return canvas.toBuffer('image/png');
}

async function renderWanted(user, subtitle) {
  const w = 600;
  const h = 780;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d4a574';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#3d2914';
  ctx.lineWidth = 12;
  ctx.strokeRect(20, 20, w - 40, h - 40);
  ctx.fillStyle = '#3d2914';
  ctx.font = 'bold 48px serif';
  ctx.textAlign = 'center';
  ctx.fillText('WANTED', w / 2, 90);
  ctx.font = '24px serif';
  ctx.fillText(subtitle || 'DEAD OR ALIVE', w / 2, 130);
  const avatar = await loadImage(user.displayAvatarURL({ extension: 'png', size: 512 }));
  ctx.drawImage(avatar, 100, 160, 400, 400);
  ctx.font = 'bold 36px serif';
  ctx.fillText(user.username.toUpperCase(), w / 2, 620);
  ctx.font = '20px serif';
  ctx.fillText('REWARD: ∞ COINS', w / 2, 660);
  return canvas.toBuffer('image/png');
}

async function renderJail(user) {
  const size = 512;
  const { canvas, ctx } = await loadAvatar(
    user.displayAvatarURL({ extension: 'png', size: 512 }),
    size
  );
  ctx.strokeStyle = 'rgba(80,80,80,0.85)';
  ctx.lineWidth = 14;
  for (let x = 40; x < size; x += 70) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, 0, size, 50);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('JAIL', size / 2, 35);
  return canvas.toBuffer('image/png');
}

async function renderStonk(user) {
  const w = 512;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const avatar = await loadImage(user.displayAvatarURL({ extension: 'png', size: 256 }));
  ctx.drawImage(avatar, 0, 0, w, h);
  ctx.fillStyle = 'rgba(0,180,0,0.55)';
  ctx.fillRect(0, h - 120, w, 120);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('STONKS ↑', w / 2, h - 70);
  ctx.font = '22px sans-serif';
  ctx.fillText(user.username, w / 2, h - 35);
  return canvas.toBuffer('image/png');
}

async function renderTrash(user) {
  const w = 512;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(0, 0, w, h);
  const avatar = await loadImage(user.displayAvatarURL({ extension: 'png', size: 200 }));
  ctx.drawImage(avatar, 156, 80, 200, 200);
  ctx.fillStyle = '#555';
  ctx.fillRect(80, 300, 352, 180);
  ctx.fillStyle = '#888';
  ctx.beginPath();
  ctx.moveTo(256, 260);
  ctx.lineTo(320, 300);
  ctx.lineTo(192, 300);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ccc';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TRASH', w / 2, 400);
  return canvas.toBuffer('image/png');
}

const GENERATORS = {
  wanted: renderWanted,
  jail: renderJail,
  stonk: renderStonk,
  trash: renderTrash,
};

module.exports = {
  FILTERS: Object.keys(FILTERS),
  GENERATORS: Object.keys(GENERATORS),
  renderFilter,
  renderMeme,
  renderWanted,
  renderJail,
  renderStonk,
  renderTrash,
};
