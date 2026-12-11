<div dir="rtl">

# ۱۲. توسعه و تست محلی

[← فهرست](README.md)

## پیش‌نیازها

- Node.js 20 یا بالاتر و npm
- برای اپ‌ها: Android Studio (JDK 17)، Xcode (مک)، .NET 8 SDK (ویندوز)

## پنل

```bash
cd panel
npm ci
npm run build
DATA_DIR=./data COOKIE_SECURE=0 node dist/server/main.js create-admin admin   # رمز را چاپ می‌کند
DATA_DIR=./data COOKIE_SECURE=0 npm start                                     # http://127.0.0.1:8080
```

برای توسعهٔ رابط کاربری با بارگذاری خودکار، در ترمینال دوم `npm run dev:web` را اجرا کنید. این دستور `/api` را به پورت 8080 می‌فرستد.

| متغیر محیطی | پیش‌فرض | توضیح |
|---|---|---|
| `DATA_DIR` | `/var/lib/opsvpn-panel` | محل `data.json` و فایل‌ها |
| `PORT` | `8080` | پورت |
| `HOST` | `127.0.0.1` | آدرس گوش دادن |
| `COOKIE_SECURE` | `1` | برای HTTP محلی `0` بگذارید |
| `RESEND_API_URL` | `https://api.resend.com` | فقط برای تست با سرور ساختگی Resend |
| `TRUST_PROXY` | روشن | پنل پشت Caddy است و IP واقعی کاربر را از هدر پراکسی می‌خواند؛ با `0` خاموش می‌شود |

دستورهای مفید: `npm run typecheck` (بررسی نوع‌ها در سرور و وب) و `npm run build`.

ساختار:
- `panel/server/`
  - `main.ts`: ادمین، نودها، کاربران
  - `appauth.ts`: ثبت‌نام اپ، گوگل و اپل
  - `portal.ts`: پنل کاربری `/account`
  - `email.ts`: ارسال با Resend یا SMTP، متن ایمیل‌ها، تنظیمات
  - `site.ts`: پلن‌ها و لینک‌ها
  - `downloads.ts`: فایل اپ‌ها
  - `store.ts`: ذخیرهٔ JSON
  - `security.ts`: هش رمز، TOTP، محدودکننده‌ها
- `panel/web/src/`: React (`pages/`، `components/`، `lib/api.ts`)

## سایت

```bash
cd landing
npm ci
npm run dev        # http://localhost:5173 ، مسیر /api/app به پنل محلی روی :8080 فرستاده می‌شود
npm run build      # خروجی در dist/
```

- `src/main.ts`: صفحهٔ اصلی
- `src/account.ts`: پنل کاربری `/account`
- `src/ui.ts`: اجزای مشترک
- `src/i18n.ts`: متن‌های انگلیسی و فارسی. هر کلید باید در هر دو زبان وجود داشته باشد.
- `src/site.ts`: خواندن داده از پنل
- `src/config.ts`: مقادیر پیش‌فرض

## Agent نود

```bash
cd node-agent
npm ci && npm run build
```

Agent برای اجرا به FreeRADIUS، PostgreSQL و WireGuard نیاز دارد. برای همین روی یک VPS آزمایشی و با `opsvpn-enable-api.sh` تستش کنید. فایل‌های اصلی:
- `src/main.ts`: API اپ‌ها، WireGuard، پراکسی
- `src/admin.ts`: API ادمین و `AGENT_VERSION`

**هر تغییر در Agent:** عدد `AGENT_VERSION` را در `node-agent/src/admin.ts` بالا ببرید. اسکریپت آپدیت نود با همین عدد موفقیت را تشخیص می‌دهد.

## تست یکپارچه بدون سرور واقعی

برای تست پنل و سایت بدون نود واقعی:

1. یک Agent ساختگی بسازید: یک سرور HTTPS کوچک Node.js که به مسیرهای `/admin/v1/*` جواب بدهد.
2. به آن گواهی self-signed با نام `localhost` بدهید، و پنل را با `NODE_EXTRA_CA_CERTS=<cert.pem>` اجرا کنید. بررسی TLS را خاموش نکنید.
3. برای ایمیل یکی از این دو کار را بکنید:
   - یک سرور SMTP ساده روی `127.0.0.1:2525` اجرا کنید و در پنل Security را روی `None` بگذارید.
   - یک سرور ساختگی جای Resend بسازید که به `POST /emails` جواب بدهد، و پنل را با `RESEND_API_URL=http://127.0.0.1:<port>` اجرا کنید.
4. با Playwright کل مسیر را خودکار تست کنید: ثبت‌نام، کد، ورود، بازیابی رمز.

## روند گیت

- کار روی یک برنچ جدا انجام می‌شود. بعد از تست، در `main` مرج می‌شود.
- اسکریپت‌های deploy همیشه از `main` می‌خوانند (مگر `BRANCH=` بدهید). پس **فقط کد تست‌شده را در `main` مرج کنید.**
- فایل‌های رمز (`.env`، keystore، `data.json`) را commit نکنید.

## افزودن یک کلید ترجمهٔ جدید

| بخش | کار |
|---|---|
| سایت | کلید را در هر دو بخش `en` و `fa` فایل `landing/src/i18n.ts` اضافه کنید. TypeScript جاافتادگی را می‌گیرد. |
| اپ‌ها | کلید را به همهٔ فایل‌های `clients/i18n/strings/*.json` اضافه کنید و `node clients/i18n/generate.mjs` را اجرا کنید. |

</div>
