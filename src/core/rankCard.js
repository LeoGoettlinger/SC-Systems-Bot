const { createCanvas, loadImage } = require('@napi-rs/canvas');

const { xpForLevel } = require('./messageTracking');

async function renderRankCard({ user, level, xp, rank, messages }) {
  const w = 934;
  const h = 282;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#23272a');
  grad.addColorStop(1, '#5865f2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(30, 30, w - 60, h - 60);

  const avatar = await loadImage(user.displayAvatarURL({ extension: 'png', size: 256 }));
  ctx.save();
  ctx.beginPath();
  ctx.arc(120, h / 2, 70, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(avatar, 50, h / 2 - 70, 140, 140);
  ctx.restore();

  ctx.fillStyle = '#fff';
  ctx.font = 'bold 36px sans-serif';
  ctx.fillText(user.username, 220, 95);

  ctx.font = '22px sans-serif';
  ctx.fillStyle = '#b9bbbe';
  ctx.fillText(`Rank #${rank} · Level ${level}`, 220, 130);
  ctx.fillText(`Messages: ${messages}`, 220, 165);

  const needed = xpForLevel(level + 1);
  const pct = Math.min(1, xp / needed);
  const barX = 220;
  const barY = 190;
  const barW = 650;
  const barH = 28;
  ctx.fillStyle = '#40444b';
  ctx.fillRect(barX, barY, barW, barH);
  ctx.fillStyle = '#5865f2';
  ctx.fillRect(barX, barY, barW * pct, barH);
  ctx.strokeStyle = '#202225';
  ctx.strokeRect(barX, barY, barW, barH);
  ctx.fillStyle = '#fff';
  ctx.font = '16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${xp} / ${needed} XP`, barX + barW / 2, barY + 19);
  ctx.textAlign = 'left';

  return canvas.toBuffer('image/png');
}

module.exports = { renderRankCard };
