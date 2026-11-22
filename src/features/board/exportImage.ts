// Renders the board to a PNG (via a plain SVG, so the canvas is never tainted).
import type { BoardItem } from '../../../shared/types';
import { sectionStyle, stickyBg } from './BoardItemView';
import { boundsOf, centerOf, edgePoint, rectOf } from './geometry';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function wrap(text: string, width: number, fontSize: number): string[] {
  const perLine = Math.max(1, Math.floor(width / (fontSize * 0.56)));
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      if ((line + ' ' + word).trim().length > perLine && line) {
        out.push(line);
        line = word;
      } else line = (line + ' ' + word).trim();
    }
    out.push(line);
  }
  return out;
}

function textBlock(lines: string[], x: number, y: number, fontSize: number, maxLines: number, anchor = 'start', color = '#1e1e1e') {
  return lines
    .slice(0, maxLines)
    .map((l, i) => `<text x="${x}" y="${y + i * fontSize * 1.25}" font-size="${fontSize}" fill="${color}" text-anchor="${anchor}" font-family="Arial, sans-serif">${esc(l)}</text>`)
    .join('');
}

export async function exportBoardPng(items: BoardItem[], fileName: string) {
  const solid = items.filter((i) => i.type !== 'connector');
  const b = boundsOf(solid.map(rectOf));
  if (!b) return false;
  const pad = 60;
  const W = Math.ceil(b.w + pad * 2);
  const H = Math.ceil(b.h + pad * 2);
  const byId = new Map(items.map((i) => [i.id, i]));
  const parts: string[] = [`<rect width="100%" height="100%" fill="#f5f5f5"/>`];
  const sorted = [...solid].sort((a, c) => a.z - c.z);

  for (const it of sorted.filter((i) => i.type === 'section')) {
    const s = sectionStyle(it.color);
    parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="12" fill="${s.bg}" stroke="${s.border}" stroke-width="1.5"/>`);
    const title = it.text || 'Section';
    parts.push(`<rect x="${it.x + 12}" y="${it.y + 12}" width="${Math.min(it.w - 24, title.length * 9 + 24)}" height="30" rx="8" fill="${s.border}"/>`);
    parts.push(textBlock([title], it.x + 24, it.y + 33, 16, 1, 'start', s.ink));
  }
  for (const c of items.filter((i) => i.type === 'connector')) {
    const a = c.fromId ? byId.get(c.fromId) : undefined;
    const z = c.toId ? byId.get(c.toId) : undefined;
    if (!a || !z) continue;
    const p1 = edgePoint(rectOf(a), centerOf(rectOf(z)));
    const p2 = edgePoint(rectOf(z), centerOf(rectOf(a)));
    parts.push(`<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="#444746" stroke-width="2.5" marker-end="url(#arrow)"/>`);
  }
  for (const it of sorted.filter((i) => i.type !== 'section')) {
    if (it.type === 'sticky') {
      const fs = Math.max(11, Math.min(24, (it.text.length < 24 ? 24 : it.text.length < 60 ? 20 : it.text.length < 120 ? 16 : 13) * (it.w / 200)));
      parts.push(`<rect x="${it.x + 2}" y="${it.y + 3}" width="${it.w}" height="${it.h}" rx="3" fill="rgba(0,0,0,.08)"/>`);
      parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="3" fill="${stickyBg(it.color)}"/>`);
      parts.push(textBlock(wrap(it.text, it.w - 32, fs), it.x + 16, it.y + 16 + fs, fs, Math.floor((it.h - 32) / (fs * 1.25))));
      if (it.votes.length) parts.push(textBlock([`👍 ${it.votes.length}`], it.x + it.w - 12, it.y + it.h - 12, 12, 1, 'end'));
    } else if (it.type === 'shape') {
      const fill = stickyBg(it.color);
      const cx = it.x + it.w / 2;
      const cy = it.y + it.h / 2;
      if (it.shape === 'ellipse') parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${it.w / 2}" ry="${it.h / 2}" fill="${fill}" stroke="rgba(0,0,0,.25)"/>`);
      else if (it.shape === 'diamond') parts.push(`<polygon points="${cx},${it.y} ${it.x + it.w},${cy} ${cx},${it.y + it.h} ${it.x},${cy}" fill="${fill}" stroke="rgba(0,0,0,.25)"/>`);
      else parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="10" fill="${fill}" stroke="rgba(0,0,0,.25)"/>`);
      const lines = wrap(it.text, it.w * 0.75, 16);
      parts.push(textBlock(lines, cx, cy - ((lines.length - 1) * 20) / 2 + 6, 16, 6, 'middle'));
    } else if (it.type === 'text') {
      const fs = Math.min(72, Math.max(12, Math.round(it.h * 0.6)));
      parts.push(textBlock(wrap(it.text, it.w, fs), it.x, it.y + fs, fs, 10));
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${b.x - pad} ${b.y - pad} ${W} ${H}">
<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" fill="#444746"/></marker></defs>
${parts.join('\n')}</svg>`;

  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const scale = Math.min(2, 8000 / Math.max(W, H));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) return false;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}
