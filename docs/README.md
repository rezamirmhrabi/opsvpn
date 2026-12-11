<div dir="rtl">

# داکیومنت OpsVPN

راهنمای کامل پروژهٔ OpsVPN: از نصب سرور VPN تا پنل مدیریت، سایت، پنل کاربری، ایمیل، اپ‌ها و API.

## فهرست

| # | بخش | برای چه کسی |
|---|---|---|
| 1 | [معماری و اجزای پروژه](01-architecture.md) | همه — اول این را بخوانید |
| 2 | [نصب و به‌روزرسانی سرور VPN (نود)](02-vpn-node.md) | مدیر سرور |
| 3 | [نصب و به‌روزرسانی سایت و پنل](03-website-and-panel-install.md) | مدیر سرور |
| 4 | [راهنمای پنل مدیریت](04-panel-guide.md) | ادمین |
| 5 | [سایت و پنل کاربری مشتری](05-website-and-account.md) | ادمین و پشتیبانی |
| 6 | [ایمیل، کد تأیید و فراموشی رمز](06-email.md) | ادمین |
| 7 | [ورود با گوگل و اپل](07-google-apple-sign-in.md) | ادمین |
| 8 | [اپ‌ها: اندروید، iOS، ویندوز، مک، افزونهٔ مرورگر](08-clients.md) | توسعه‌دهنده |
| 9 | [مرجع API](09-api-reference.md) | توسعه‌دهنده |
| 10 | [امنیت](10-security.md) | همه |
| 11 | [نگهداری، بکاپ و عیب‌یابی](11-operations.md) | مدیر سرور |
| 12 | [توسعه و تست محلی](12-development.md) | توسعه‌دهنده |

مشخصات فنی پروتکل‌ها و قرارداد API قدیمی‌تر: [PROTOCOL_CONTRACT.md](PROTOCOL_CONTRACT.md) (انگلیسی).

## شروع سریع (خلاصه)

۱. **روی هر سرور VPN** (اوبونتو ۲۴.۰۴، با root):

```bash
git clone https://github.com/rezamirmhrabi/opsvpn.git /root/opsvpn-src && cd /root/opsvpn-src
DOMAIN=vpn1.example.com EMAIL=you@example.com bash server/opsvpn-install.sh
DOMAIN=vpn1.example.com NODE_NAME="Germany - Frankfurt" NODE_COUNTRY=DE NODE_CITY=Frankfurt NODE_ID=de1 \
  bash server/opsvpn-enable-api.sh
```

آخر خروجی، **آدرس و توکن پنل** چاپ می‌شود.

۲. **روی سرور سایت و پنل** (یک سرور جدا):

```bash
curl -fsSL https://raw.githubusercontent.com/rezamirmhrabi/opsvpn/main/server/opsvpn-web-deploy.sh | bash
```

رمز اولین ادمین یک بار چاپ می‌شود.

۳. در پنل: **Servers → Add server** و آدرس `https://<دامنهٔ نود>:9444` و توکن را وارد کنید، بعد **Publish list for apps**.

۴. در پنل: **Settings → App sign-up** را روشن کنید و **Email** را تنظیم کنید (Resend پیشنهاد می‌شود). **Website** را برای پلن‌ها، لینک‌ها و فایل اپ‌ها پر کنید.

جزئیات هر مرحله در بخش‌های بالا آمده است.

## واژه‌ها

| واژه | معنی |
|---|---|
| **نود (Node)** | هر سرور VPN. پروتکل‌ها و برنامهٔ `opsvpn-agent` روی آن نصب است. |
| **Agent** | سرویس `opsvpn-agent` روی هر نود؛ API اپ‌ها، API پنل و پراکسی مرورگر روی پورت `9444`. |
| **پنل (Panel)** | پنل مدیریت ادمین، مثلاً `panel.opsvpn.live`. همهٔ نودها را با هم مدیریت می‌کند. |
| **سایت (Landing)** | سایت عمومی، مثلاً `opsvpn.live`، به‌همراه پنل کاربری `/account`. |
| **توکن پنل** | رمزی که پنل با آن به Agent هر نود وصل می‌شود (`PANEL_TOKEN`). |

</div>
