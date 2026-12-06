// نقطة دخول Vercel (Serverless Function): كل مسارات /api/* تمر من هنا
import { createApp } from './app.mjs';

const e = process.env;
let appPromise;
function getApp() {
  appPromise ||= createApp({
    databaseUrl: e.TURSO_DATABASE_URL, authToken: e.TURSO_AUTH_TOKEN, jwtSecret: e.JWT_SECRET, tz: e.TZ_NAME || 'Africa/Cairo',
    secureCookies: true, trustProxy: true, adminUsername: e.ADMIN_USERNAME, adminPassword: e.ADMIN_PASSWORD,
  }).then((a) => {
    if (a.generated) console.log(`تم إنشاء مدير النظام: ${a.generated.username} / ${a.generated.password}`);
    return a;
  }).catch((err) => { appPromise = null; throw err; });
  return appPromise;
}

export default async function handler(req, res) {
  try { const app = await getApp(); await app.handle(req, res); }
  catch (err) {
    console.error('startup/handler error:', err);
    if (!res.headersSent) { res.statusCode = 500; res.setHeader('content-type', 'application/json; charset=utf-8'); }
    res.end(JSON.stringify({ error: 'تعذر تشغيل الخادم. تحقق من متغيرات البيئة (TURSO_DATABASE_URL / TURSO_AUTH_TOKEN / JWT_SECRET).' }));
  }
}
