<div dir="rtl">

# ۸. اپ‌ها: اندروید، iOS، ویندوز، مک، افزونهٔ مرورگر

[← فهرست](README.md)

همهٔ اپ‌ها دو آدرس دارند:

| آدرس | کاربرد | مقدار فعلی |
|---|---|---|
| **Node API** | ورود، لیست سرور، کانفیگ VPN | `https://opsvpn.tech:9444/api/v1/` |
| **Panel API** | ساخت حساب، ورود با گوگل/اپل، حذف حساب | `https://opsvpn.live/api/app/v1/` |

اپ‌ها بعد از ورود، لیست کامل سرورها را از نود می‌گیرند (همان لیستی که پنل با **Publish list for apps** پخش کرده). برای همین اضافه شدن سرور جدید نیازی به آپدیت اپ ندارد.

اگر دامنه‌ها را عوض کردید، این آدرس‌ها را در هر اپ عوض کنید و دوباره build بگیرید:

| اپ | فایل |
|---|---|
| Android | `clients/android/app/build.gradle.kts` → `API_BASE_URL` و `PANEL_API_URL` |
| iOS | `clients/ios/OpsVPN/Info.plist` → `OPSVPN_API_BASE_URL` |
| macOS | `clients/macos/Sources/OpsVPN/Core/OpsAPIClient.swift` → `baseURL` |
| Windows | `clients/windows/src/OpsVPN.Core/Network/OpsApiClient.cs` → `DefaultNodeApi` و `DefaultPanelApi` |
| افزونهٔ مرورگر | `clients/browser-extension/src/config.js` |

## ترجمه‌ها

متن همهٔ اپ‌ها از یک منبع ساخته می‌شود: `clients/i18n/strings/<زبان>.json`. ۱۷ زبان پشتیبانی می‌شود:

| کد | زبان | کد | زبان | کد | زبان |
|---|---|---|---|---|---|
| `en` | انگلیسی | `fa` | فارسی | `ar` | عربی |
| `ary` | عربی مراکشی | `de` | آلمانی | `es` | اسپانیایی |
| `fr` | فرانسوی | `hi` | هندی | `id` | اندونزیایی |
| `it` | ایتالیایی | `ja` | ژاپنی | `ko` | کره‌ای |
| `pt` | پرتغالی | `ru` | روسی | `tr` | ترکی |
| `uk` | اوکراینی | `zh` | چینی | | |

بعد از تغییر متن‌ها این دستور را اجرا کنید:

```bash
node clients/i18n/generate.mjs
```

این اسکریپت فایل‌های ترجمهٔ اندروید، ویندوز و افزونه را می‌سازد. اگر کلیدی در یک زبان جا افتاده باشد، چیزی نمی‌نویسد و خطا می‌دهد. ترجمه‌های سایت جدا هستند (`landing/src/i18n.ts`).

## اندروید (`clients/android/`)

- Kotlin و Jetpack Compose. `minSdk 26` (اندروید ۸)، `targetSdk 35`. شناسهٔ اپ `com.opsvpn.android`. نسخهٔ فعلی `1.4.1`.
- پروتکل‌ها:
  - WireGuard و IKEv2 (اندروید ۱۱ به بالا) بدون نیاز به چیز اضافه کار می‌کنند.
  - OpenVPN (`libovpnexec.so`) و Cisco AnyConnect (`libopenconnect.so`) در `app/src/main/jniLibs/` هستند و با `native/build-native.sh` ساخته می‌شوند. فقط برای `arm64-v8a` و `armeabi-v7a` ساخته شده‌اند؛ روی گوشی‌های x86 (بیشتر شبیه‌سازها) این دو پروتکل غیرفعال نمایش داده می‌شوند.
- امکانات دیگر: Quick Settings Tile، سرویس پیش‌زمینه، ذخیرهٔ رمزنگاری‌شده، ورود با گوگل (Credential Manager) و اپل (روش وب).

ساخت:

```bash
cd clients/android
gradle assembleDebug      # یا در Android Studio (JDK 17، Android SDK 36)
gradle assembleRelease    # نسخهٔ انتشار
```

> **امضا:**
> - نسخهٔ debug با کلید ثابت `keystore/opsvpn-debug.keystore` امضا می‌شود. این کلید عمومی است و **برای انتشار مناسب نیست**.
> - نسخهٔ release با کلید خودتان امضا می‌شود. یک بار بسازید:
>   ```bash
>   keytool -genkeypair -keystore keystore/opsvpn-release.jks -alias opsvpn -keyalg RSA -keysize 4096 -validity 10000
>   ```
> - سپس فایل `keystore/release.properties` را بسازید. این فایل در گیت نادیده گرفته می‌شود:
>   ```properties
>   storeFile=keystore/opsvpn-release.jks
>   storePassword=...
>   keyAlias=opsvpn
>   keyPassword=...
>   ```
> - به‌جای این فایل می‌توانید متغیرهای محیطی `OPSVPN_KEYSTORE`، `OPSVPN_KEYSTORE_PASSWORD`، `OPSVPN_KEY_ALIAS` و `OPSVPN_KEY_PASSWORD` را تنظیم کنید.
> - بدون کلید، خروجی `app-release-unsigned.apk` است و روی گوشی نصب نمی‌شود.
> - از فایل keystore نسخهٔ پشتیبان نگه دارید. اگر گم شود، دیگر نمی‌توانید نسخهٔ جدیدی منتشر کنید که روی نسخهٔ نصب‌شده آپدیت شود.
> - SHA-1 همین کلید را در Google Cloud ثبت کنید، وگرنه ورود با گوگل در نسخهٔ release کار نمی‌کند ([بخش ۷](07-google-apple-sign-in.md)). اگر از Play App Signing استفاده می‌کنید، SHA-1 کلید Play را هم ثبت کنید.
> - برای Google Play از `gradle bundleRelease` استفاده کنید. خروجی آن فایل `.aab` است.

انتشار: فایل APK را در پنل آپلود کنید (**Website → App files → Android**) یا در Google Play منتشر کنید.

## iOS (`clients/ios/`)

- SwiftUI با NetworkExtension، برای iOS 16 به بالا.
- پروتکل‌های نسخهٔ ۱:
  - WireGuard (WireGuardKit، افزونهٔ Packet Tunnel).
  - IKEv2 بومی.
  - OpenVPN و AnyConnect در این نسخه نیستند.
- ساخت روی مک با Xcode و XcodeGen. Go هم برای WireGuardKit لازم است:

```bash
brew install xcodegen go
cd clients/ios
DEVELOPMENT_TEAM=<TeamID> xcodegen
open OpsVPN.xcodeproj
```

- App IDها به این قابلیت‌ها نیاز دارند: **Network Extensions**، **Personal VPN**، **App Groups** و **Sign in with Apple**.
- برای ورود با Apple، `com.opsvpn.client` را در پنل به Apple client IDs اضافه کنید.
- انتشار در App Store به حساب سازمانی Apple Developer نیاز دارد.
- جزئیات کامل در [`clients/ios/README.md`](../clients/ios/README.md).

## macOS (`clients/macos/`)

- اپ منوبار با SwiftUI و نصب‌کنندهٔ `.pkg`.
- ابزارهای WireGuard، OpenVPN و OpenConnect داخل اپ قرار می‌گیرند. یک helper با دسترسی root و قانون sudoers هم نصب می‌شود، به همین دلیل اتصال رمز مک را نمی‌پرسد.

ساخت روی مک:

```bash
brew install wireguard-tools wireguard-go bash openvpn openconnect dylibbundler
bash clients/macos/build-pkg.sh
```

- خروجی برای همان معماری CPU مکی است که روی آن build می‌گیرید. برای مک‌های M-series روی Apple Silicon build بگیرید.
- IKEv2 یک بار تأیید پروفایل در **System Settings → Privacy & Security → Profiles** لازم دارد. WireGuard پروتکل پیشنهادی است.
- سافاری API پراکسی برای افزونه ندارد. کاربران سافاری از اپ مک استفاده کنند، که کل سیستم را از VPN عبور می‌دهد.

## ویندوز (`clients/windows/`)

- .NET 8 و سه پروژه:
  - `OpsVPN.Core`: API، اعتبارسنجی، ساخت کانفیگ، قوانین kill switch. تست واحد دارد.
  - `OpsVPN.Service`: سرویس LocalSystem پشت named pipe احراز هویت‌شده. WireGuardNT، IKEv2، OpenVPN، OpenConnect و kill switch با فایروال ویندوز.
  - `OpsVPN.App`: اپ WPF.

ساخت:

```bash
cd clients/windows && ./build.sh     # تست‌ها و dist/OpsVPN-Windows-<ver>.zip (نصب با install.ps1 داخل آن)
iscc installer\OpsVPN.iss            # روی ویندوز، برای ساخت setup.exe
```

جزئیات امنیتی و محل برنامه‌های VPN: [`clients/windows/README.md`](../clients/windows/README.md).

## افزونهٔ مرورگر (`clients/browser-extension/`)

- Chrome، Edge و Brave (Manifest V3)، و Firefox.
- ورود و ثبت‌نام، انتخاب لوکیشن، عبور ترافیک **مرورگر** از پراکسی HTTPS نود (`:9444`)، و جلوگیری از نشت WebRTC.

ساخت:

```bash
cd clients/browser-extension && node build.mjs
```

- خروجی کروم: `dist/opsvpn-chrome-<ver>.zip`.
  - انتشار در Chrome Web Store.
  - برای تست: `chrome://extensions` → Developer mode → Load unpacked → `dist/chrome`.
- خروجی فایرفاکس: `dist/opsvpn-firefox-<ver>.xpi`.
  - برای نصب دائمی باید در addons.mozilla.org امضا شود.
  - برای تست: `about:debugging` → Load Temporary Add-on.
- پراکسی فقط به آدرس‌های عمومی و پورت‌های `PROXY_ALLOWED_PORTS` وصل می‌شود. رمز اشتباه پشت‌سرهم، ۱۵ دقیقه خطای 429 می‌دهد.

## backend مرکزی (`backend/`): اختیاری

یک کنترل‌پلین NestJS و PostgreSQL که در طراحی اولیه بود. در راه‌اندازی فعلی (پنل و نودها) **استفاده نمی‌شود.** اگر لازمش داشتید:

```bash
cd backend
cp .env.example .env     # JWT_SECRET، JWT_REFRESH_SECRET، ADMIN_API_KEY، POSTGRES_PASSWORD را با openssl rand -hex 32 پر کنید
docker compose up -d
npm ci && npm run build && set -a && . ./.env && set +a && npm start
```

تا وقتی یکی از رمزها خالی باشد یا هنوز مقدار نمونه داشته باشد، اجرا نمی‌شود.

</div>
