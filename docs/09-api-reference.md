<div dir="rtl">

# ۹. مرجع API

[← فهرست](README.md)

سه API در سیستم هست:

| API | آدرس پایه | کاربر | احراز هویت |
|---|---|---|---|
| **API اپ روی نود** | `https://<node>:9444/api/v1` | اپ‌ها و افزونه | JWT (`Authorization: Bearer`) |
| **API ادمین روی نود** | `https://<node>:9444/admin/v1` | فقط پنل | `Authorization: Bearer <PANEL_TOKEN>` و در صورت تنظیم، `PANEL_ALLOWED_IPS` |
| **API پنل** | `https://<panel>/api/...` | رابط پنل، سایت، اپ‌ها | بسته به مسیر (پایین) |

همهٔ بدنه‌ها JSON هستند. خطاها به این شکل‌اند: `{"message": "..."}` با کد HTTP مناسب. `429` یعنی محدودیت تعداد درخواست.

## ۱. API اپ روی نود (`/api/v1`)

| متد و مسیر | توضیح |
|---|---|
| `POST /auth/login` | `{username, password, deviceId?, deviceName?, platform?}` ← توکن access و refresh. دستگاه حذف‌شده: `401` با `code: "device_removed"` |
| `POST /auth/refresh` | `{refreshToken}` ← توکن‌های جدید |
| `GET /auth/me` | اطلاعات حساب: انقضا، تعداد دستگاه و … |
| `GET /servers` | لیست سرورها |
| `POST /devices/wireguard/register` | `{serverId, deviceId, deviceName, platform, publicKey}` ← کانفیگ WireGuard (IP، کلید سرور، PSK، endpoint، DNS) |
| `GET /devices` | دستگاه‌های کاربر |
| `DELETE /devices/:deviceId` | حذف دستگاه |
| `DELETE /devices/wireguard/:serverId/:deviceId` | حذف پیر WireGuard |
| `GET /servers/:id/profiles/ikev2` | اطلاعات اتصال IKEv2 |
| `GET /servers/:id/profiles/openvpn?transport=udp\|tcp` | فایل `.ovpn` |
| `GET /servers/:id/profiles/openconnect` | اطلاعات AnyConnect |
| `GET /servers.json` (بدون `/api/v1`) | لیست عمومی سرورها |

شکل دقیق پاسخ‌ها: [PROTOCOL_CONTRACT.md](PROTOCOL_CONTRACT.md).

## ۲. API ادمین روی نود (`/admin/v1`)

| متد و مسیر | توضیح |
|---|---|
| `GET /health` | سلامت و اطلاعات سیستم، از جمله نسخهٔ Agent |
| `GET /overview` | آمار کاربران، ترافیک و سیستم |
| `GET /users` | لیست کاربران |
| `POST /users` | `{username, password, maxDevices, expiresAt, note}` ساخت کاربر |
| `GET /users/:u` | جزئیات: اتصال‌ها، دستگاه‌ها، تاریخچه، مصرف |
| `PATCH /users/:u` | تغییر رمز، انقضا، تعداد دستگاه، غیرفعال‌سازی، یادداشت |
| `DELETE /users/:u` | حذف کاربر |
| `POST /users/:u/kick` | قطع همهٔ اتصال‌ها |
| `GET /users/:u/devices` | دستگاه‌های کاربر |
| `DELETE /users/:u/devices/:id` | حذف یک دستگاه |
| `GET /sessions` | اتصال‌های زنده |
| `GET /devices` | همهٔ دستگاه‌ها |
| `DELETE /devices/:id` | حذف دستگاه |
| `GET /traffic` | ترافیک روزانه |
| `GET` / `PUT /servers-json` | خواندن و نوشتن لیست سرورها برای اپ‌ها |

API داخلی (`http://127.0.0.1:9443/agent/v1/*`، فقط روی خود نود، با هدر `x-opsvpn-agent-secret`): `GET /health`، `POST /wireguard/reconcile`، `GET /openvpn/profile/:transport`.

## ۳. API پنل

### عمومی برای اپ‌ها و سایت (`/api/app/v1`)

| متد و مسیر | توضیح |
|---|---|
| `GET /config` | روش‌های فعال: `signupEnabled`، `signupClosedReason`، `trialDays`، `google`، `apple`، `emailVerification`، `passwordReset` |
| `GET /site` | پلن‌ها، لینک‌ها، لوکیشن‌ها و فایل‌های دانلود برای سایت |
| `GET` / `HEAD /download/:platform` | دانلود فایل اپ (با پشتیبانی Range) |
| `POST /signup` | ثبت‌نام از اپ `{username, password}` ← `{username, password, expiresAt}` |
| `POST /auth/google` | `{idToken}` ← اطلاعات حساب VPN |
| `POST /auth/apple` | `{idToken}` ← اطلاعات حساب VPN |
| `GET /auth/google/start?return=` و `GET /auth/apple/start?return=` | روش وب |
| `POST /auth/google/callback` و `POST /auth/apple/callback` | برگشت از گوگل/اپل ← ریدایرکت به `return?code=` |
| `POST /auth/exchange` | `{code}` ← اطلاعات حساب (یک‌بارمصرف، ۲ دقیقه) |
| `POST /account/delete` | `{username, password}` حذف حساب |

### پنل کاربری سایت (`/api/app/v1/portal`)

با کوکی `opsvpn_account` کار می‌کند. همهٔ درخواست‌های `POST` باید هدر `X-OpsVPN: 1` داشته باشند (محافظت CSRF).

| متد و مسیر | توضیح |
|---|---|
| `POST /login` | `{username, password}`. فیلد `username` می‌تواند ایمیل هم باشد. |
| `POST /signup` | `{username, email, password, lang}` ← `{ok}` یا `{verify: true, id, email}` (اگر کد ایمیل شده باشد) |
| `POST /signup/verify` | `{id, code}` ساخت حساب بعد از تأیید |
| `POST /code/resend` | `{id}` ارسال دوبارهٔ کد (حداقل ۶۰ ثانیه فاصله) |
| `POST /reset/start` | `{login, lang}` ← `{id}` (همیشه پاسخ یکسان) |
| `POST /reset/finish` | `{id, code, password}` رمز جدید و ورود |
| `POST /exchange` | `{code}` ورود بعد از گوگل/اپل |
| `POST /logout` | خروج |
| `GET /me` | همهٔ اطلاعات داشبورد |
| `POST /password` | `{current, next}` تغییر رمز |
| `POST /devices/remove` | `{deviceId}` |
| `POST /disconnect` | قطع همهٔ اتصال‌ها |
| `POST /delete` | `{password}` حذف حساب |

### رابط ادمین (`/api/*`)

با کوکی ورود ادمین کار می‌کند. همهٔ درخواست‌هایی که چیزی را تغییر می‌دهند باید هدر `X-CSRF-Token` داشته باشند (مقدارش در پاسخ `/api/auth/me` است).

| گروه | مسیرها |
|---|---|
| ورود و حساب | `POST /auth/login` `{username, password, totp?}`، `POST /auth/logout`، `GET /auth/me`، `POST /auth/password`، `POST /auth/totp/setup`، `POST /auth/totp/enable`، `POST /auth/totp/disable` |
| ادمین‌ها | `GET` / `POST /admins`، `DELETE /admins/:username` |
| سرورها | `GET` / `POST /nodes`، `PUT` / `DELETE /nodes/:id`، `POST /nodes/:id/test`، `POST /nodes/publish-server-list` |
| کاربران | `GET` / `POST /users`، `GET` / `PATCH` / `DELETE /users/:username`، `POST /users/:username/kick` |
| پایش | `GET /overview`، `GET /sessions`، `GET /devices`، `GET /audit`، `GET /health` |
| سایت | `GET /site`، `PUT /site/plans`، `PUT /site/settings`، `GET /site/files`، `PUT` / `DELETE /site/files/:platform` (آپلود با بدنهٔ باینری و `?name=&version=`) |
| ثبت‌نام | `GET` / `PUT /signup-settings`، `GET /app-accounts` |
| ایمیل | `GET` / `PUT /email-settings`، `POST /email-settings/test` `{to}` |

</div>
