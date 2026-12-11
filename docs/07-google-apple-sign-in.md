<div dir="rtl">

# ۷. ورود با گوگل و اپل

[← فهرست](README.md)

اپ‌ها و سایت (`/account`) می‌توانند با حساب گوگل یا اپل ثبت‌نام و ورود کنند. اولین ورود یک حساب VPN با نام کاربری خودکار و رمز تصادفی روی همهٔ سرورها می‌سازد. مشتری این رمز را در داشبورد `/account` می‌بیند و می‌تواند عوضش کند.

تا وقتی شناسه‌ها در پنل وارد نشده‌اند، دکمه‌های گوگل و اپل در سایت نمایش داده نمی‌شوند و در اپ پیام «فعلاً در دسترس نیست» دارند. ثبت‌نام با نام کاربری مستقل از این‌ها کار می‌کند.

در همهٔ آدرس‌های پایین، `opsvpn.live` را با مقدار **Panel public URL** در **Settings → App sign-up** جایگزین کنید.

## گوگل

در [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services**:

1. **OAuth consent screen:** نام اپ، ایمیل پشتیبانی و دامنهٔ `opsvpn.live` را وارد کنید و منتشر کنید (Publish).
2. **Credentials → Create credentials → OAuth client ID → Web application**:
   - **Authorized JavaScript origins:** `https://opsvpn.live`
   - **Authorized redirect URIs:** `https://opsvpn.live/api/app/v1/auth/google/callback`
3. **Credentials → OAuth client ID → Android** (برای اپ اندروید):
   - Package name: `com.opsvpn.android`
   - SHA-1 کلید امضای اپ. اگر از Google Play App Signing استفاده می‌کنید، SHA-1 را از Play Console بردارید.
4. در پنل → **Settings → App sign-up → Google OAuth client IDs**، هر شناسه در یک خط:
   - **خط اول باید Client ID نوع Web باشد.** اپ اندروید از همین به‌عنوان `serverClientId` استفاده می‌کند.
   - بعد Client ID اندروید (و iOS اگر دارید).

ورود گوگل در اپ اندروید با Credential Manager انجام می‌شود. سایت، اپ ویندوز و افزونهٔ مرورگر از روش وب (`/auth/google/start`) استفاده می‌کنند.

## اپل

در [Apple Developer](https://developer.apple.com/account/resources/) → **Certificates, Identifiers & Profiles**:

1. **Identifiers → App IDs:** برای App ID اپ iOS، قابلیت **Sign in with Apple** را روشن کنید.
2. **Identifiers → Services IDs:** یک Services ID بسازید، مثلاً `live.opsvpn.signin`، و Sign in with Apple را روی آن فعال کنید:
   - **Domains:** `opsvpn.live`
   - **Return URLs:** `https://opsvpn.live/api/app/v1/auth/apple/callback`
3. در پنل → **Apple client IDs**، هر شناسه در یک خط:
   - **خط اول Services ID** (برای روش وب: اندروید، سایت، ویندوز و افزونه)
   - بعد Bundle ID اپ iOS

اپ اندروید با روش وب وارد می‌شود و از راه `opsvpn://auth` به اپ برمی‌گردد.

## امنیت

- توکن‌های گوگل و اپل با کلیدهای عمومی خود گوگل و اپل بررسی می‌شوند. `aud` باید یکی از شناسه‌های واردشده باشد.
- روش وب از `state` و `nonce` یک‌بارمصرف استفاده می‌کند. کد برگشتی فقط **۲ دقیقه** و **یک بار** قابل استفاده است (`/auth/exchange`).
- بعد از ورود، فقط به این آدرس‌ها برگردانده می‌شود: اسکیم اپ، آدرس افزونهٔ مرورگر، loopback اپ دسکتاپ، یا `<Panel public URL>/account`.

</div>
