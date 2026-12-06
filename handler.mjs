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

// رموز أخطاء التشغيل: رسالة آمنة للمستخدم + السبب الحقيقي في سجلات Vercel فقط
function classify(err) {
  const m = String(err?.message || err);
  if (/JWT_SECRET/.test(m)) return ['E1', 'إعدادات الأمان غير مكتملة'];
  if (/ADMIN_PASSWORD|ADMIN_USERNAME/.test(m)) return ['E2', 'إعدادات حساب المدير غير صالحة'];
  if (!e.TURSO_DATABASE_URL) return ['E3', 'إعدادات قاعدة البيانات غير مكتملة'];
  return ['E4', 'تعذر الاتصال بقاعدة البيانات'];
}

export default async function handler(req, res) {
  try { const app = await getApp(); await app.handle(req, res); }
  catch (err) {
    const [code, why] = classify(err);
    console.error(`[${code}] startup/handler error:`, err);
    if (res.headersSent) return res.end();
    res.statusCode = 503; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-store');
    const body = { error: `النظام غير متاح حاليًا. يرجى إبلاغ مدير النظام (رمز الخطأ ${code}).`, code };
    if (e.DEBUG_SETUP === '1') body.detail = `${why}: ${String(err?.message || err).slice(0, 300)}`; // للتشخيص أثناء الإعداد فقط
    res.end(JSON.stringify(body));
  }
}
