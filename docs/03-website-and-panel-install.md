<div dir="rtl">

# ۳. نصب و به‌روزرسانی سایت و پنل

[← فهرست](README.md)

سایت عمومی (`opsvpn.live`) و پنل مدیریت (`panel.opsvpn.live`) روی **یک سرور جدا** از سرورهای VPN نصب می‌شوند. هر دو با یک دستور نصب و با همان دستور به‌روز می‌شوند.

## پیش‌نیازها

- سرور با **Ubuntu 22.04 یا 24.04** و دسترسی root. حداقل ۱ گیگ رم کافی است.
- رکوردهای DNS از نوع **A** که همه به IP همین سرور اشاره کنند:
  - `opsvpn.live`
  - `www.opsvpn.live`
  - `panel.opsvpn.live`
- اگر از Cloudflare استفاده می‌کنید، رکوردها را روی **DNS only** (ابر خاکستری) بگذارید.
- پورت‌های `80` و `443` باز باشند.

## نصب یا به‌روزرسانی (یک دستور)

```bash
sudo -i
curl -fsSL https://raw.githubusercontent.com/rezamirmhrabi/opsvpn/main/server/opsvpn-web-deploy.sh | bash
```

اسکریپت `server/opsvpn-web-deploy.sh` این کارها را انجام می‌دهد:

1. کد را از گیت‌هاب در `/root/opsvpn-src` می‌گیرد یا به‌روز می‌کند. اگر فایلی را روی سرور دستی تغییر داده باشید، در `git stash` نگه داشته می‌شود.
2. DNS هر سه دامنه را چک می‌کند و اگر اشتباه باشد هشدار می‌دهد.
3. پنل را با `panel/install.sh` نصب می‌کند: Node.js 20، Caddy، سرویس `opsvpn-panel`، و نصب پکیج‌ها با `npm ci` و build.
4. سایت را با `landing/install.sh` build می‌کند و در Caddy تنظیم می‌کند.
5. سرویس‌ها و HTTPS را چک می‌کند و نتیجه را با `OK` یا `FAIL` نشان می‌دهد.

اجرای دوباره **امن** است. ادمین‌ها، نودها، پلن‌ها، حساب‌ها و تنظیمات حفظ می‌شوند.

### تنظیمات اختیاری

قبل از `bash` بنویسید، مثلاً `... | DOMAIN=example.com EMAIL=me@example.com bash`:

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `DOMAIN` | `opsvpn.live` | دامنهٔ سایت |
| `PANEL_DOMAIN` | `panel.$DOMAIN` | دامنهٔ پنل |
| `EMAIL` | — | ایمیل Let's Encrypt |
| `WWW` | `1` | سرو کردن `www.$DOMAIN` (ریدایرکت به دامنهٔ اصلی) |
| `PANEL_PORT` | `8080` | پورت داخلی پنل |
| `BRANCH` | `main` | برنچ گیت |
| `REPO_URL` | مخزن OpsVPN | آدرس مخزن |
| `SRC_DIR` | `/root/opsvpn-src` | محل نگه‌داری کد |

## اولین ورود

در اولین نصب، **رمز ادمین اول یک بار** در خروجی چاپ می‌شود. نام کاربری پیش‌فرض `admin` است.

1. به `https://panel.opsvpn.live` بروید و وارد شوید.
2. در **Settings → Change password** رمز را عوض کنید. حداقل ۱۰ کاراکتر.
3. در **Settings → Two-factor sign-in (2FA)** ورود دومرحله‌ای را با Google Authenticator یا Authy روشن کنید.

اگر رمز را گم کردید:

```bash
opsvpn-panel-admin admin            # رمز تصادفی جدید چاپ می‌کند و 2FA را خاموش می‌کند
opsvpn-panel-admin admin 'NewPass'  # رمز مشخص
opsvpn-panel-admin newadmin         # ساخت ادمین جدید
```

## ساختار روی سرور

| مسیر / سرویس | توضیح |
|---|---|
| `opsvpn-panel` (systemd) | برنامهٔ پنل روی `127.0.0.1:8080` |
| `caddy` (systemd) | وب‌سرور، HTTPS خودکار |
| `/etc/caddy/sites/*.caddy` | سایت‌های OpsVPN در Caddy (هر نصب‌کننده فایل خودش را می‌نویسد) |
| `/var/lib/opsvpn-panel/data.json` | همهٔ داده‌های پنل ← **بکاپ بگیرید** |
| `/var/lib/opsvpn-panel/downloads/` | فایل‌های اپ آپلودشده |
| `/opt/opsvpn-panel` | برنامهٔ پنل build‌شده |
| `/usr/local/bin/opsvpn-panel-admin` | ساخت ادمین یا ریست رمز ادمین |
| `/root/opsvpn-src` | کد |

Caddy روی دامنهٔ سایت، مسیر `/api/app/*` را به پنل می‌فرستد. به همین دلیل اپ‌ها و صفحهٔ `/account` از آدرس `https://opsvpn.live/api/app/v1/...` استفاده می‌کنند و پنل می‌تواند روی ساب‌دامنهٔ جدا بماند.

## نصب جداگانه (پیشرفته)

اگر می‌خواهید فقط یکی را نصب کنید:

```bash
cd /root/opsvpn-src
DOMAIN=panel.opsvpn.live EMAIL=you@example.com bash panel/install.sh    # فقط پنل
DOMAIN=opsvpn.live EMAIL=you@example.com WWW=1 bash landing/install.sh   # فقط سایت
```

- اگر پنل روی همان سرور باشد، `landing/install.sh` پورت پنل را از سرویس `opsvpn-panel` می‌خواند و `/api/app/*` را به آن وصل می‌کند.
- با `PANEL_PORT=0` این اتصال خاموش می‌شود. در این حالت سایت فقط مقادیر پیش‌فرض `landing/src/config.ts` را نشان می‌دهد و ثبت‌نام و `/account` کار نمی‌کنند.

## بعد از نصب

1. نودها را اضافه کنید ([بخش ۴](04-panel-guide.md#servers)).
2. ثبت‌نام و ایمیل را تنظیم کنید ([بخش ۶](06-email.md)).
3. پلن‌ها، لینک‌ها و فایل اپ‌ها را در **Website** وارد کنید.
4. سایت را باز کنید و یک ثبت‌نام آزمایشی در `/account` انجام دهید.

</div>
