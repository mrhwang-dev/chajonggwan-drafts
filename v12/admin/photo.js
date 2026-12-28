// 고른 사진을 브라우저에서 사이트 형식으로 줄인다(서버는 줄이지 않고 검사만 한다). 규칙은 rules.js의 UPLOAD.
//  - 한도: 파일 크기 25MB 이하, 화소 수 5,000만 화소(50MP) 이하(N18).
//  - 사진의 방향(EXIF)은 createImageBitmap(file, { imageOrientation: 'from-image' })로 바로 세운다.
//  - 'from-image'를 모르는 옛 브라우저(Chrome 112·Firefox 111·Safari 16 전)에서는 옵션 없이 다시 열고,
//    방향이 적용되지 않았으면 캔버스에서 EXIF 값대로 돌리며, 그것도 안 되면 <img>로 풀어 그린다(N20).
//  - 큰 사진은 지원하는 브라우저에서 createImageBitmap의 resizeWidth·resizeHeight로 처음부터 줄여 열어 메모리를 아끼고,
//    줄여 연 결과의 비율이 기대와 다르면 줄이지 않고 다시 연다.
//  - webp: canvas.toBlob('image/webp')를 쓰고, 못 만드는 브라우저(Safari·아이폰)에서는 vendor/webp의 WebAssembly 인코더를 쓴다.
//  - JPEG(사진 현장 가장 큰 사본): 긴 변 2048px, 1MB 이하가 될 때까지 품질을 낮춘다.
import { UPLOAD, UPLOAD_MAX_SOURCE, UPLOAD_MAX_PIXELS, imageSize } from './rules.js';

export class PhotoError extends Error {}

const MB = n => (n / 1048576).toFixed(1).replace(/\.0$/, '');
const HEIC_MSG = 'HEIC(아이폰 기본 사진 형식)라 이 브라우저가 열지 못합니다. 아이폰 Safari에서 고르면 보통 JPEG로 바뀌어 올라갑니다. 컴퓨터에서는 JPEG로 내보내 올리세요. 아이폰 설정 > 카메라 > 포맷을 "높은 호환성"으로 두고 찍어도 됩니다.';
const FORMAT_MSG = '이 브라우저가 열지 못하는 사진 형식입니다. JPEG나 PNG로 바꿔 다시 골라 주세요.';
const pixelMsg = (w, h) => `사진 화소가 너무 큽니다(${w}×${h}, 약 ${Math.round(w * h / 1e6)}MP). 한 장당 5,000만 화소(50MP) 이하만 됩니다. 크기를 줄이거나 다른 사진을 골라 주세요.`;

// 16×8 JPEG + EXIF 방향 6(301바이트). 옵션 없는 createImageBitmap·<img>가 EXIF 방향을 스스로 적용하는지 1ms 안에 확인한다(N20)
const EXIF_PROBE_B64 = '/9j/4QAiRXhpZgAASUkqAAgAAAABABIBAwABAAAABgAAAAAAAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIABADASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AAA//2Q==';
let probeBlob = null;
function getProbeBlob() {
  if (!probeBlob) {
    const bin = atob(EXIF_PROBE_B64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    probeBlob = new Blob([u8], { type: 'image/jpeg' });
  }
  return probeBlob;
}
let probedFromImgFn = null, probedFromImgExif = null;
async function fromImageBitmapAppliesExif() {
  const fn = globalThis.createImageBitmap;
  if (typeof fn !== 'function') return false;
  if (probedFromImgFn === fn && probedFromImgExif !== null) return probedFromImgExif;
  try {
    const b = await fn(getProbeBlob(), { imageOrientation: 'from-image' });
    probedFromImgFn = fn;
    probedFromImgExif = b.width === 8 && b.height === 16;
    b.close?.();
    return probedFromImgExif;
  } catch {
    // 탐색이 일시 실패하면 기억하지 않고 다음 사진에서 다시 탐색한다.
    // 이번 사진은 from-image가 적용됐다고 보며, 방향 5~8은 호출처의 isSwappedVsExif가 따로 잡는다(N25).
    return true;
  }
}
let probedCibFn = null, probedCibExif = null;
async function defaultBitmapAppliesExif() {
  const fn = globalThis.createImageBitmap;
  if (typeof fn !== 'function') return false;
  if (probedCibFn === fn && probedCibExif !== null) return probedCibExif;
  probedCibFn = fn;
  try {
    const b = await fn(getProbeBlob());
    probedCibExif = b.width === 8 && b.height === 16;
    b.close?.();
  } catch { probedCibExif = false; }
  return probedCibExif;
}
let probedImgExif = null;
async function imgAppliesExif() {
  if (probedImgExif !== null) return probedImgExif;
  try {
    const img = await loadImgEl(getProbeBlob());
    probedImgExif = img.naturalWidth === 8 && img.naturalHeight === 16;
  } catch { probedImgExif = false; }
  return probedImgExif;
}

// APP1 조각(buf[start..]) 안의 EXIF 방향(TIFF IFD0 태그 0x0112). 5~8은 90°·270° 회전이라 가로세로가 바뀐다
function parseExifOri(b, start) {
  if (!b || start + 18 >= b.length) return 1;
  if (b[start + 4] !== 0x45 || b[start + 5] !== 0x78 || b[start + 6] !== 0x69 || b[start + 7] !== 0x66 || b[start + 8] !== 0 || b[start + 9] !== 0) return 1;
  const t = start + 10;
  const le = b[t] === 0x49 && b[t + 1] === 0x49;
  if (!le && !(b[t] === 0x4d && b[t + 1] === 0x4d)) return 1;
  const u16 = o => le ? (b[o] | (b[o + 1] << 8)) : ((b[o] << 8) | b[o + 1]);
  const u32 = o => le ? ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000) : ((b[o] * 0x1000000) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]));
  const ifd = t + u32(t + 4);
  if (ifd + 2 > b.length) return 1;
  const n = u16(ifd);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > b.length) break;
    if (u16(e) === 0x0112) {
      const v = u16(e + 8);
      return v >= 1 && v <= 8 ? v : 1;
    }
  }
  return 1;
}
function pngSize(b) {
  if (!b || b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
  const u32 = o => (b[o] * 0x1000000) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
  const width = u32(16), height = u32(20);
  return width && height ? { width, height } : null;
}
const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
// JPEG 조각 길이를 따라 file.slice로 이동하며 EXIF 방향과 SOF(가로·세로)를 읽는다(후속 6 참고 7: APP 조각이 커서 SOF가 64KB 뒤에 있어도 풀기 전에 50MP 판정)
async function peekJpeg(file, head) {
  if (!head || head.length < 4 || head[0] !== 0xff || head[1] !== 0xd8) return null;
  let buf = head, bufStart = 0, pos = 2, ori = 1, reads = 0;
  const ensure = async (at, need) => {
    if (at >= file.size) return false;
    if (at >= bufStart && at + need <= bufStart + buf.length) return true;
    if (reads >= 64) return false;
    reads++;
    const end = Math.min(file.size, at + Math.max(65536, need));
    buf = new Uint8Array(await file.slice(at, end).arrayBuffer());
    bufStart = at;
    return buf.length >= Math.min(need, file.size - at);
  };
  for (let step = 0; step < 512 && pos + 2 < file.size; step++) {
    if (!(await ensure(pos, 4))) break;
    while (pos < bufStart + buf.length && buf[pos - bufStart] !== 0xff) pos++;
    while (pos + 1 < bufStart + buf.length && buf[pos - bufStart + 1] === 0xff) pos++;
    if (!(await ensure(pos, 4))) break;
    const off = pos - bufStart;
    if (buf[off] !== 0xff) break;
    const m = buf[off + 1];
    if (m === 0xda || m === 0xd9) break;
    if (m === 0x00 || m === 0x01 || m === 0xd8 || (m >= 0xd0 && m <= 0xd7)) { pos += 2; continue; }
    const len = (buf[off + 2] << 8) | buf[off + 3];
    if (len < 2) break;
    if (m === 0xe1 && ori === 1) {
      const want = Math.min(len + 2, 65536);
      if (await ensure(pos, want)) ori = parseExifOri(buf, pos - bufStart);
    } else if (SOF_MARKERS.has(m)) {
      if (await ensure(pos, 9)) {
        const s = pos - bufStart;
        const height = (buf[s + 5] << 8) | buf[s + 6];
        const width = (buf[s + 7] << 8) | buf[s + 8];
        if (width && height) {
          const swap = ori >= 5 && ori <= 8;
          return { width, height, vw: swap ? height : width, vh: swap ? width : height, ori };
        }
      }
      break;
    }
    pos += 2 + len;
  }
  return null;
}
async function peekPhotoSize(file) {
  try {
    const b = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
    const p = pngSize(b);
    if (p) return { width: p.width, height: p.height, vw: p.width, vh: p.height, ori: 1 };
    const w = imageSize(b, 'webp');
    if (w) return { width: w.width, height: w.height, vw: w.width, vh: w.height, ori: 1 };
    const j = await peekJpeg(file, b);
    if (j) return j;
  } catch { /* 읽지 못하면 아래 디코더에 맡긴다 */ }
  return null;
}

function ratioMatches(bmp, meta) {
  if (!meta || !meta.vw || !meta.vh || !bmp.width || !bmp.height) return true;
  const want = meta.vw / meta.vh;
  const got = bmp.width / bmp.height;
  return Math.abs(got - want) / want <= 0.03;
}
function isSwappedVsExif(w, h, meta) {
  if (!meta || meta.ori < 5 || meta.ori > 8 || meta.width === meta.height || !w || !h) return false;
  const got = w / h, rawR = meta.width / meta.height, expR = meta.vw / meta.vh;
  return Math.abs(got - rawR) < Math.abs(got - expR);
}
function applyExif(src, ori) {
  const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
  const swap = ori >= 5 && ori <= 8;
  const c = document.createElement('canvas');
  c.width = swap ? h : w;
  c.height = swap ? w : h;
  const g = c.getContext('2d');
  switch (ori) {
    case 2: g.transform(-1, 0, 0, 1, w, 0); break;
    case 3: g.transform(-1, 0, 0, -1, w, h); break;
    case 4: g.transform(1, 0, 0, -1, 0, h); break;
    case 5: g.transform(0, 1, 1, 0, 0, 0); break;
    case 6: g.transform(0, 1, -1, 0, h, 0); break;
    case 7: g.transform(0, -1, -1, 0, h, w); break;
    case 8: g.transform(0, -1, 1, 0, 0, w); break;
    default: break;
  }
  g.drawImage(src, 0, 0);
  return c;
}
function loadImgEl(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img load failed')); };
    img.src = url;
  });
}
async function decodeViaImg(file, meta) {
  const img = await loadImgEl(file);
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) throw new Error('empty img');
  if (!meta && w * h > UPLOAD_MAX_PIXELS) throw new PhotoError(pixelMsg(w, h));
  if (meta && meta.ori > 1 && (isSwappedVsExif(w, h, meta) || !(await imgAppliesExif()))) {
    return applyExif(img, meta.ori);
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0);
  return c;
}

// 파일 → 바로 세운 그림(ImageBitmap 또는 HTMLCanvasElement). 크기(25MB)·화소 수(50MP)·형식을 먼저 보고, 크면 처음부터 줄여 연다(N18·N20)
export async function openPhoto(file, maxSide = UPLOAD.photo.jpg.max) {
  const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  if (!heic && file.type && !file.type.startsWith('image/')) throw new PhotoError('사진 파일이 아닙니다. JPEG, PNG, WebP 사진을 골라 주세요.');
  if (file.size > UPLOAD_MAX_SOURCE) {
    const mb = MB(file.size);
    const lead = mb === '25' ? '25MB를 넘어' : `${mb}MB라 25MB를 넘어`;
    throw new PhotoError(`${lead} 올리지 않았습니다. 사진은 한 장당 25MB까지 됩니다. 크기를 줄이거나 다른 사진을 골라 주세요.`);
  }
  const meta = await peekPhotoSize(file);
  if (meta && meta.width * meta.height > UPLOAD_MAX_PIXELS) throw new PhotoError(pixelMsg(meta.width, meta.height));
  let bmp = null;
  let noFromImage = false;
  if (typeof globalThis.createImageBitmap === 'function') {
    // MDN 기준: createImageBitmap의 imageOrientation: 'from-image'는 Chrome 112+, Firefox 111+, Safari 16+부터 지원
    // (resizeWidth·resizeHeight는 Chrome 54+, Firefox 98+, Safari 15+). 줄여 연 결과의 비율이 기대와 다르면 줄이지 않고 다시 연다.
    // 옵션을 말없이 무시하는 옛 Firefox(42~92) 꼴에서는 둘째 시도 뒤에도 방향이 어긋날 수 있으므로 탐색 결과로 applyExif를 적용한다(후속 7 참고 3).
    if (meta && maxSide && Math.max(meta.vw, meta.vh) > maxSide) {
      const opt = { imageOrientation: 'from-image', resizeQuality: 'high', ...(meta.vw >= meta.vh ? { resizeWidth: maxSide } : { resizeHeight: maxSide }) };
      try {
        bmp = await createImageBitmap(file, opt);
        if (!ratioMatches(bmp, meta)) { bmp.close?.(); bmp = null; }
      } catch (e) {
        if (e instanceof TypeError) noFromImage = true;
        bmp = null;
      }
    }
    if (!bmp && !noFromImage) {
      try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
      catch (e) {
        if (e instanceof TypeError) noFromImage = true;
        bmp = null;
      }
    }
    if (bmp && meta && meta.ori > 1 && (isSwappedVsExif(bmp.width, bmp.height, meta) || !(await fromImageBitmapAppliesExif()))) {
      const rot = applyExif(bmp, meta.ori);
      bmp.close?.();
      bmp = rot;
    }
    if (!bmp) {
      // N20: 'from-image'를 모르는 옛 브라우저에서는 옵션 없이 다시 열고, EXIF 방향이 빠졌으면 캔버스에서 돌린다
      try {
        bmp = await createImageBitmap(file);
        if (meta && meta.ori > 1 && (isSwappedVsExif(bmp.width, bmp.height, meta) || !(await defaultBitmapAppliesExif()))) {
          const rot = applyExif(bmp, meta.ori);
          bmp.close?.();
          bmp = rot;
        }
      } catch { bmp = null; }
    }
  }
  if (!bmp) {
    // createImageBitmap이 없거나 모두 실패하면 <img>로 풀어 캔버스에 그린다(N20)
    try { bmp = await decodeViaImg(file, meta); }
    catch (e) {
      if (e instanceof PhotoError) throw e;
      throw new PhotoError(heic ? HEIC_MSG : FORMAT_MSG);
    }
  }
  if (!meta && bmp.width * bmp.height > UPLOAD_MAX_PIXELS) {
    const { width, height } = bmp;
    bmp.close?.();
    throw new PhotoError(pixelMsg(width, height));
  }
  return bmp;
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
    if (!b) throw new PhotoError('이 브라우저에서 사진을 줄이지 못했습니다. 다른 브라우저(크롬, 사파리 최신판)에서 해 주세요.');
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
// 같은 사진을 두 번 고르는 것을 막는다(A7): 이름·크기·마지막 수정 시각이 모두 같으면 같은 파일로 본다
export const sameFile = (a, b) => !!a && !!b && a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
export const dataUrl = blob => new Promise(res => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(''); r.readAsDataURL(blob); });

// kind: 'cover'(표지 한 장) 또는 'photo'(사진 현장의 한 장)
// 돌려주는 값: { files: { 크기 이름: base64 }, width, height, preview(480px blob) }
// 올릴 때는 크기 하나씩 api/upload/part로 보낸다(H1: 한 요청이 작아야 서버 CPU가 10ms 안에 든다)
export async function makeSet(kind, bmp) {
  const spec = UPLOAD[kind];
  const W = bmp.width, H = bmp.height;
  // 가장 큰 사본(jpg·full)의 가로를 먼저 정해 모든 가로 갈래가 min(u.max, mainW)와 정확히 일치하게 맞춘다(참고 1)
  const mainSpec = spec[kind === 'photo' ? 'jpg' : 'full'];
  const mainScale = Math.min(1, mainSpec.max / (mainSpec.side === 'width' ? W : Math.max(W, H)));
  const mainW = Math.max(1, Math.round(W * mainScale));
  const mainH = Math.max(1, Math.round(H * mainScale));
  const files = {};
  let preview = null;
  for (const [k, u] of Object.entries(spec)) {
    let w, h;
    if (u.side === 'long') { w = mainW; h = mainH; }
    else {
      w = Math.min(u.max, mainW);
      h = Math.max(1, Math.round(w * mainH / mainW));
    }
    const blob = await fit(canvasOf(bmp, w, h), u.type, u.bytes);
    files[k] = await b64(blob);
    if (k === 'w480') preview = blob;
  }
  return { files, width: mainW, height: mainH, preview };
}
