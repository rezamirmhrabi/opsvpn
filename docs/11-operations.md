<div dir="rtl">

# ۱۱. نگهداری، بکاپ و عیب‌یابی

[← فهرست](README.md)

## به‌روزرسانی

| چه چیزی | کجا | دستور |
|---|---|---|
| سایت و پنل | سرور سایت | `curl -fsSL https://raw.githubusercontent.com/rezamirmhrabi/opsvpn/main/server/opsvpn-web-deploy.sh \| bash` |
| Agent نود | هر سرور VPN | `curl -fsSL https://raw.githubusercontent.com/rezamirmhrabi/opsvpn/main/server/opsvpn-node-update.sh \| bash` |
| اپ‌ها | — | build جدید و آپلود در **Website → App files** |

هر دو اسکریپت داده‌ها را نگه می‌دارند و اجرای دوباره‌شان امن است. روند پیشنهادی: اول تغییرات در برنچ تست شوند، بعد در `main` مرج شوند، بعد اسکریپت‌ها اجرا شوند.

## بکاپ

### سرور پنل (مهم‌ترین)

همهٔ تنظیمات پنل در یک پوشه است:

```bash
tar czf /root/opsvpn-panel-$(date +%F).tgz -C /var/lib opsvpn-panel
```

بکاپ روزانه با cron:

```bash
echo '17 3 * * * root tar czf /root/opsvpn-panel-$(date +\%F).tgz -C /var/lib opsvpn-panel && find /root -name "opsvpn-panel-*.tgz" -mtime +14 -delete' > /etc/cron.d/opsvpn-panel-backup
```

فایل بکاپ را به جای دیگری هم کپی کنید. **این فایل رمزها را دارد؛** جای امن نگه دارید.

بازگردانی:

```bash
systemctl stop opsvpn-panel
tar xzf /root/opsvpn-panel-YYYY-MM-DD.tgz -C /var/lib
chown -R opsvpn-panel: /var/lib/opsvpn-panel
systemctl start opsvpn-panel
```

### نودها

کاربران روی هر نود در PostgreSQL هستند:

```bash
sudo -u postgres pg_dumpall | gzip > /root/opsvpn-node-$(date +%F).sql.gz
tar czf /root/opsvpn-node-files-$(date +%F).tgz /root/opsvpn /etc/wireguard /opt/opsvpn-node-agent/.env
```

## لاگ‌ها و وضعیت

| سرویس | دستور |
|---|---|
| پنل | `systemctl status opsvpn-panel` و `journalctl -u opsvpn-panel -n 100` |
| Caddy (HTTPS) | `systemctl status caddy` و `journalctl -u caddy -n 100` |
| Agent نود | `systemctl status opsvpn-agent` و `journalctl -u opsvpn-agent -n 100` |
| WireGuard | `wg show` |
| IKEv2 | `ipsec statusall` یا `swanctl --list-sas` |
| به‌روزرسانی نود | `/root/opsvpn/node-update.log` |

لاگ کارهای ادمین‌ها، ثبت‌نام‌ها، ورودها و ایمیل‌ها در پنل است: **Activity log**.

## عیب‌یابی رایج

| مشکل | بررسی و راه‌حل |
|---|---|
| سایت یا پنل HTTPS ندارد | DNS را چک کنید: `dig +short opsvpn.live` باید IP سرور باشد (در Cloudflare: DNS only). `journalctl -u caddy -n 50`. |
| در `/account` پیام «ثبت‌نام فعلاً بسته است» | **Settings → App sign-up** را روشن کنید. |
| «ثبت‌نام به‌محض آنلاین شدن اولین سرور باز می‌شود» | هیچ سروری در پنل اضافه نشده است. |
| «Servers are unreachable» در ثبت‌نام | پنل به هیچ نودی وصل نمی‌شود. **Servers** را باز کنید و دکمهٔ تست را بزنید. |
| افزودن سرور: `Unauthorized` | توکن اشتباه کپی شده یا IP پنل در `PANEL_ALLOWED_IPS` نیست ([بخش ۴](04-panel-guide.md#servers)). |
| اپ سرور جدید را نشان نمی‌دهد | در پنل **Publish list for apps** را بزنید. |
| کد ایمیل نمی‌رسد | [بخش ۶ → عیب‌یابی](06-email.md#troubleshooting) |
| ورود با گوگل خطای `redirect_uri_mismatch` می‌دهد | آدرس Redirect در Google Cloud باید دقیقاً `https://<Panel public URL>/api/app/v1/auth/google/callback` باشد. |
| کاربر وصل می‌شود ولی اینترنت ندارد | روی نود `sysctl net.ipv4.ip_forward` باید `1` باشد. `nft list ruleset` را بررسی کنید. پورت‌ها در فایروال ارائه‌دهنده باز باشند. |
| Agent بعد از آپدیت بالا نیامد | اسکریپت آپدیت خودکار نسخهٔ قبلی را برمی‌گرداند. لاگ: `/root/opsvpn/node-update.log`. |
| رمز ادمین پنل فراموش شده | `opsvpn-panel-admin admin` |

موقع درخواست کمک، خروجی این دستورها را بفرستید. **توکن، رمز یا محتوای فایل‌های `.env` و `.secrets` را نفرستید.**

```bash
systemctl status opsvpn-panel caddy --no-pager | head -30      # سرور سایت
systemctl status opsvpn-agent --no-pager | head -20; journalctl -u opsvpn-agent -n 30 --no-pager   # نود
```

</div>
