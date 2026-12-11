<div dir="rtl">

# ۲. نصب و به‌روزرسانی سرور VPN (نود)

[← فهرست](README.md)

هر سرور VPN (نود) دو مرحله نصب دارد:

1. **`server/opsvpn-install.sh`**: پروتکل‌ها، FreeRADIUS، PostgreSQL، DNS، فایروال و گواهی SSL را نصب می‌کند.
2. **`server/opsvpn-enable-api.sh`**: سرویس `opsvpn-agent` را نصب می‌کند. این سرویس API اپ‌ها، API پنل و پراکسی مرورگر را روی پورت `9444` ارائه می‌دهد.

## پیش‌نیازها

- یک VPS تازه با **Ubuntu 24.04 LTS** و دسترسی root.
- یک دامنه یا ساب‌دامنه (مثلاً `de1.example.com`) با رکورد **A** به IP همین سرور. این رکورد **قبل از** نصب باید تنظیم شده باشد، چون گواهی Let's Encrypt با آن گرفته می‌شود.
- پورت‌های لازم در فایروال ارائه‌دهندهٔ VPS باز باشند:
  - `80/tcp` برای گرفتن گواهی
  - `9444/tcp`
  - `51820/udp` (WireGuard)
  - `500/udp` و `4500/udp` (IKEv2)
  - در صورت فعال بودن: `1194/udp` و `8443/tcp` (OpenVPN)، `443/tcp+udp` (ocserv)
  - پورت SSH

## مرحلهٔ ۱: نصب پروتکل‌ها

```bash
sudo -i
apt-get update && apt-get install -y git
git clone https://github.com/rezamirmhrabi/opsvpn.git /root/opsvpn-src
cd /root/opsvpn-src
DOMAIN=de1.example.com EMAIL=you@example.com bash server/opsvpn-install.sh
```

### تنظیمات اختیاری (قبل از `bash` بنویسید)

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `DOMAIN` | — (الزامی) | دامنهٔ نود |
| `EMAIL` | — | ایمیل برای Let's Encrypt |
| `ENABLE_IKEV2` | `1` | نصب IKEv2 |
| `ENABLE_WIREGUARD` | `1` | نصب WireGuard |
| `ENABLE_OPENVPN` | `0` | نصب OpenVPN (UDP 1194 و TCP 8443) |
| `ENABLE_OCSERV` | `0` | نصب Cisco AnyConnect (443) |
| `ENABLE_BROWSER_PROXY` | `1` | پراکسی مرورگر |
| `PROXY_PORT` | `9444` | پورت API و پراکسی |
| `SSH_PORT` | `22` | پورت SSH برای باز ماندن در فایروال |

مثال با همهٔ پروتکل‌ها:

```bash
ENABLE_OPENVPN=1 ENABLE_OCSERV=1 DOMAIN=de1.example.com EMAIL=you@example.com bash server/opsvpn-install.sh
```

اجرای دوباره امن است: رمزهای قبلی (در `/root/opsvpn/.secrets`) دوباره استفاده می‌شوند.

## مرحلهٔ ۲: نصب Agent

```bash
cd /root/opsvpn-src
DOMAIN=de1.example.com NODE_NAME="Germany - Frankfurt" NODE_COUNTRY=DE NODE_CITY=Frankfurt NODE_ID=de1 \
  bash server/opsvpn-enable-api.sh
```

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `DOMAIN` | خودکار | از `node.env` نصب قبلی یا تنها گواهی Let's Encrypt سرور تشخیص داده می‌شود |
| `NODE_NAME` | `Germany - Frankfurt` | نام نمایشی سرور در اپ‌ها |
| `NODE_COUNTRY` | `DE` | کد دوحرفی کشور (برای پرچم) |
| `NODE_CITY` | `Frankfurt` | شهر |
| `NODE_ID` | `de1` | شناسهٔ یکتای نود (برای هر نود متفاوت باشد) |
| `PROXY_PORT` | `9444` | پورت HTTPS عمومی |
| `AGENT_PORT` | `9443` | پورت داخلی (فقط `127.0.0.1`) |
| `PROXY_ALLOWED_PORTS` | `80,443,8080,8443` | پورت‌های مقصد مجاز برای پراکسی مرورگر |
| `PANEL_ALLOWED_IPS` | خالی | اگر IP سرور پنل را بدهید، API ادمین فقط از همان IP پذیرفته می‌شود |
| `ROTATE_PANEL_TOKEN` | `0` | با `1` توکن پنل عوض می‌شود |
| `WG_PRUNE_LEGACY_ORPHANS` | `0` | با `1` پیرهای قدیمی WireGuard که کاربرشان وجود ندارد حذف می‌شوند |

در اجرای دوباره، مقادیری که نداده‌اید از `/opt/opsvpn-node-agent/.env` قبلی خوانده می‌شوند. `AGENT_SECRET` و توکن پنل هم حفظ می‌شوند.

### خروجی مهم

آخر اجرا چیزی شبیه این چاپ می‌شود:

```
==> Admin panel connection for this node (Servers > Add server in the panel):
      URL   : https://de1.example.com:9444
      Token : <۶۴ کاراکتر>
```

این دو را در پنل وارد کنید (**Servers → Add server**). توکن را برای کسی نفرستید و در چت یا تیکت کپی نکنید.

اگر توکن را گم کردید:

```bash
grep '^PANEL_TOKEN=' /opt/opsvpn-node-agent/.env | cut -d= -f2-
```

## به‌روزرسانی Agent

روی هر نود با root:

```bash
curl -fsSL https://raw.githubusercontent.com/rezamirmhrabi/opsvpn/main/server/opsvpn-node-update.sh | bash
```

این اسکریپت:

1. کد را در `/root/opsvpn-src` به‌روز می‌کند.
2. از `/opt/opsvpn-node-agent` بکاپ می‌گیرد (۳ بکاپ آخر نگه داشته می‌شوند).
3. Agent جدید را با همان تنظیمات و توکن نصب می‌کند.
4. سلامت و نسخهٔ Agent را چک می‌کند و اگر بالا نیامد، **خودکار** نسخهٔ قبلی را برمی‌گرداند.

لاگ در `/root/opsvpn/node-update.log` ذخیره می‌شود. در پنل نیاز به تغییری نیست. تنظیمات اختیاری: `BRANCH`، `REPO_URL`، `SRC_DIR`.

نسخهٔ Agent را این‌طور ببینید:

```bash
curl -s -H "x-opsvpn-agent-secret: $(grep '^AGENT_SECRET=' /opt/opsvpn-node-agent/.env | cut -d= -f2-)" \
  http://127.0.0.1:9443/agent/v1/health
```

## دستورهای خط فرمان روی نود

| دستور | کار |
|---|---|
| `opsvpn-user add <user> <pass> [max_devices]` | ساخت کاربر فقط روی همین نود (معمولاً از پنل بسازید تا روی همه ساخته شود) |
| `opsvpn-user del <user>` | حذف کاربر، باطل کردن توکن‌ها و پیرهای WireGuard او |
| `opsvpn-wg add <user> <device>` | ساخت دستی کانفیگ WireGuard |
| `opsvpn-wg del <user> <device>` | حذف کانفیگ WireGuard |
| `opsvpn-wg list` | لیست پیرهای WireGuard |
| `systemctl status opsvpn-agent` | وضعیت Agent |
| `journalctl -u opsvpn-agent -n 100` | لاگ Agent |

Agent هر ۶۰ ثانیه پیرهای WireGuard کاربرهای حذف‌شده را پاک می‌کند. پیرهای قدیمی با نام `user-device` که به هیچ کاربری نمی‌خورند در لاگ با کلمهٔ `Legacy` گزارش می‌شوند.

## فایل‌ها و مسیرها روی نود

| مسیر | محتوا |
|---|---|
| `/root/opsvpn/.secrets` | رمزهای RADIUS و پایگاه‌داده |
| `/root/opsvpn/node.env` | دامنهٔ نود |
| `/root/opsvpn/clients/` | پروفایل‌های OpenVPN و کانفیگ‌های WireGuard دستی |
| `/opt/opsvpn-node-agent/` | کد Agent |
| `/opt/opsvpn-node-agent/.env` | تنظیمات Agent، از جمله `AGENT_SECRET` و `PANEL_TOKEN` (فقط root) |
| `/etc/wireguard/wg0.conf` | کانفیگ WireGuard |
| `/etc/letsencrypt/live/<domain>/` | گواهی SSL (تمدید خودکار؛ بعد از تمدید، Agent ری‌استارت می‌شود) |

## افزودن نود جدید

1. دو مرحلهٔ نصب بالا را روی سرور جدید اجرا کنید. `NODE_ID` باید متفاوت باشد، مثلاً `nl1`.
2. در پنل: **Servers → Add server**.
3. **Publish list for apps** را بزنید تا لیست سرورها روی همهٔ نودها به‌روز شود.
4. **محدودیت فعلی:** کاربرهایی که قبلاً ساخته شده‌اند به‌طور خودکار روی نود جدید ساخته **نمی‌شوند**. پنل هم فعلاً دکمه‌ای برای کپی کاربر به سرور جدید ندارد. کاربرهای جدید (از پنل یا ثبت‌نام سایت) روی همهٔ نودها، از جمله نود جدید، ساخته می‌شوند. برای کاربر قدیمی، اگر رمزش را دارید، روی نود جدید `opsvpn-user add <user> <pass> <max_devices>` بزنید. انقضا را بعداً از پنل تنظیم کنید.

</div>
