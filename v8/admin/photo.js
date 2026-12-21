// 고른 사진을 브라우저에서 사이트 형식으로 줄인다(서버는 줄이지 않고 검사만 한다). 규칙은 rules.js의 UPLOAD.
//  - 사진의 방향(EXIF)은 createImageBitmap(file, { imageOrientation: 'from-image' })로 바로 세운다.
//  - webp: canvas.toBlob('image/webp')를 쓰고, 못 만드는 브라우저(Safari·아이폰)에서는 vendor/webp의 WebAssembly 인코더를 쓴다.
//  - JPEG(사진 현장 원본): 긴 변 2048px, 2MB 이하가 될 때까지 품질을 낮춘다.
import { UPLOAD, UPLOAD_MAX_SOURCE } from './rules.js';

export class PhotoError extends Error {}

const MB = n => (n / 1048576).toFixed(1).replace(/\.0$/, '');
const HEIC_MSG = 'HEIC(아이폰 기본 사진 형식)라 이 브라우저가 열지 못합니다. 아이폰 Safari에서 고르면 보통 JPEG로 바뀌어 올라갑니다. 컴퓨터에서는 사진을 JPEG로 내보내 다시 고르거나, 아이폰 설정 > 카메라 > 포맷에서 "높은 호환성"을 고른 뒤 찍은 사진을 쓰세요.';
const FORMAT_MSG = '이 브라우저가 열지 못하는 사진 형식입니다. JPEG나 PNG로 바꿔 다시 골라 주세요.';

// 파일 → 바로 세운 그림(ImageBitmap). 크기와 형식을 먼저 본다
export async function openPhoto(file) {
  const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  if (!heic && file.type && !file.type.startsWith('image/')) throw new PhotoError('사진 파일이 아닙니다. JPEG, PNG, WebP 사진을 골라 주세요.');
  if (file.size > UPLOAD_MAX_SOURCE) throw new PhotoError(`${MB(file.size)}MB라 올리지 않았습니다. 사진 한 장은 5MB까지 올립니다. 휴대폰에서 보낼 때 크기를 줄이거나 다른 사진을 골라 주세요.`);
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new PhotoError(heic ? HEIC_MSG : FORMAT_MSG); }
}

function canvasOf(bmp, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; // 투명한 PNG가 JPEG에서 검게 나오지 않게
  g.fillRect(0, 0, w, h);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  return c;
}
const toBlob = (c, type, q) => new Promise(res => c.toBlob(res, type, q));

let nativeWebp;
async function canWebp() {
  if (nativeWebp === undefined) {
    const c = document.createElement('canvas'); c.width = c.height = 2;
    nativeWebp = (await toBlob(c, 'image/webp', 0.8))?.type === 'image/webp';
  }
  return nativeWebp;
}
let wasm;
async function webp(c, q) {
  if (await canWebp()) return toBlob(c, 'image/webp', q);
  wasm = wasm || import('./vendor/webp/encode.js');
  const { default: encode } = await wasm;
  const data = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  return new Blob([await encode(data, { quality: Math.round(q * 100) })], { type: 'image/webp' });
}
async function fit(c, type, maxBytes) {
  for (const q of [0.82, 0.74, 0.66, 0.58, 0.5, 0.42]) {
    const b = type === 'jpeg' ? await toBlob(c, 'image/jpeg', q) : await webp(c, q);
    if (!b) throw new PhotoError('이 브라우저에서 사진을 만들지 못했습니다. 다른 브라우저(크롬, 사파리 최신판)에서 해 주세요.');
    if (b.size <= maxBytes) return b;
  }
  throw new PhotoError('사진을 충분히 줄이지 못했습니다. 다른 사진을 골라 주세요.');
}
const b64 = blob => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).slice(String(r.result).indexOf(',') + 1));
  r.onerror = () => rej(new PhotoError('사진을 읽지 못했습니다.'));
  r.readAsDataURL(blob);
});
export const dataUrl = blob => new Promise(res => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(''); r.readAsDataURL(blob); });

// kind: 'cover'(표지 한 장) 또는 'photo'(사진 현장의 한 장)
// 돌려주는 값: { files: { 이름: base64 }, width, height, preview(480px blob) }
export async function makeSet(kind, bmp) {
  const spec = UPLOAD[kind];
  const W = bmp.width, H = bmp.height;
  const files = {};
  let width = W, height = H, preview = null;
  for (const [k, u] of Object.entries(spec)) {
    const s = Math.min(1, u.side === 'long' ? u.max / Math.max(W, H) : u.max / W);
    const w = Math.max(1, Math.round(W * s)), h = Math.max(1, Math.round(H * s));
    const blob = await fit(canvasOf(bmp, w, h), u.type, u.bytes);
    files[k] = await b64(blob);
    if (u.side === 'long') { width = w; height = h; }
    if (k === 'w480') preview = blob;
  }
  return { files, width, height, preview };
}
