import crypto from 'node:crypto';

// ───────── كلمات المرور (scrypt غير متزامن) ─────────
const SC = { N: 32768, r: 8, p: 1, keylen: 64, maxmem: 128 * 1024 * 1024 };
// حدّ تزامن scrypt: يمنع استنزاف الذاكرة/المعالج بإغراق نقطة الدخول (كل عملية ~32MB)
let active = 0; const waiting = [];
const acquire = () => new Promise((r) => { if (active < 4) { active++; r(); } else waiting.push(r); });
const release = () => { const n = waiting.shift(); if (n) n(); else active--; };
const scrypt = async (pw, salt, o) => { await acquire(); try { return await scryptRaw(pw, salt, o); } finally { release(); } };
const scryptRaw = (pw, salt, o) => new Promise((res, rej) => crypto.scrypt(pw, salt, o.keylen, { N: o.N, r: o.r, p: o.p, maxmem: o.maxmem }, (e, k) => (e ? rej(e) : res(k))));
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const k = await scrypt(pw, salt, SC);
  return `s1$${SC.N}$${salt.toString('base64url')}$${k.toString('base64url')}`;
}
export async function verifyPassword(pw, stored) {
  try {
    const [v, n, salt, hash] = String(stored).split('$');
    if (v !== 's1') return false;
    const k = await scrypt(pw, Buffer.from(salt, 'base64url'), { ...SC, N: Number(n) });
    const h = Buffer.from(hash, 'base64url');
    return h.length === k.length && crypto.timingSafeEqual(h, k);
  } catch { return false; }
}
// قياس زمن ثابت تقريبًا عند عدم وجود المستخدم (يمنع كشف أسماء المستخدمين بالتوقيت)
export const DUMMY_HASH = await hashPassword(crypto.randomBytes(12).toString('hex'));

export function passwordProblem(pw, username = '') {
  if (typeof pw !== 'string' || pw.length < 10) return 'كلمة المرور يجب ألا تقل عن 10 أحرف';
  if (pw.length > 200) return 'كلمة المرور طويلة جدًا';
  if (!/[A-Za-z؀-ۿ]/.test(pw) || !/[0-9٠-٩\W_]/.test(pw)) return 'يجب أن تحتوي كلمة المرور على حروف وأرقام أو رموز';
  if (username && pw.toLowerCase().includes(String(username).toLowerCase())) return 'يجب ألا تحتوي كلمة المرور على اسم المستخدم';
  if (/^(.)\1+$/.test(pw) || /(password|123456|qwerty|admin)/i.test(pw)) return 'كلمة المرور شائعة وسهلة التخمين';
  return null;
}

// ───────── JWT (HS256 فقط) ─────────
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const HEAD = b64({ alg: 'HS256', typ: 'JWT' });
export function signJwt(payload, secret, ttlSec) {
  const body = b64({ ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttlSec });
  const sig = crypto.createHmac('sha256', secret).update(`${HEAD}.${body}`).digest('base64url');
  return `${HEAD}.${body}.${sig}`;
}
export function verifyJwt(token, secret) {
  if (typeof token !== 'string') return null;
  const p = token.split('.');
  if (p.length !== 3 || p[0] !== HEAD) return null;
  const exp = crypto.createHmac('sha256', secret).update(`${p[0]}.${p[1]}`).digest();
  let got; try { got = Buffer.from(p[2], 'base64url'); } catch { return null; }
  if (got.length !== exp.length || !crypto.timingSafeEqual(got, exp)) return null;
  let pl; try { pl = JSON.parse(Buffer.from(p[1], 'base64url').toString()); } catch { return null; }
  if (!pl || typeof pl.exp !== 'number' || pl.exp < Date.now() / 1000) return null;
  return pl;
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (n = 32) => crypto.randomBytes(n).toString('base64url');
export const secretEqual = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest(); const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

// ───────── تنظيف وتطبيع النصوص العربية ─────────
export const stripCtl = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‎‏‪-‮⁦-⁩﻿]/g, '');
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩'; const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export function digitsToLatin(s) {
  return String(s).replace(/[٠-٩۰-۹]/g, (d) => { const i = AR_DIGITS.indexOf(d); return String(i >= 0 ? i : FA_DIGITS.indexOf(d)); });
}
// تطبيع رقم السيارة للبحث والتفرد: أرقام لاتينية، بدون مسافات/شرطات، توحيد الألفات والياء والتاء المربوطة، حروف كبيرة
export function normPlate(s) {
  return digitsToLatin(stripCtl(s)).replace(/[ً-ْـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[\s\-_.\/\\]+/g, '').toUpperCase();
}
export const normText = (s) => digitsToLatin(stripCtl(s)).trim();

// ───────── أخطاء الواجهة ─────────
export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const bad = (m, extra) => new HttpError(400, m, extra);
export const unauth = (m = 'يجب تسجيل الدخول') => new HttpError(401, m);
export const forbidden = (m = 'غير مصرح لك بهذا الإجراء') => new HttpError(403, m);
export const notFound = (m = 'غير موجود') => new HttpError(404, m);
export const conflict = (m, extra) => new HttpError(409, m, extra);
