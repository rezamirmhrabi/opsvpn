# OpsVPN برای iOS

اپ SwiftUI با NetworkExtension، برای iOS 16 به بالا (آیفون و آیپد).

| | |
|---|---|
| Bundle ID اپ | `com.opsvpn.client` |
| افزونهٔ تونل WireGuard | `com.opsvpn.client.wireguard` |
| App Group | `group.com.opsvpn.client` |
| Keychain group | `$(AppIdentifierPrefix)com.opsvpn.client.shared` |

## پروتکل‌ها در نسخهٔ ۱

- **WireGuard**: با WireGuardKit، داخل افزونهٔ Packet Tunnel. پیشنهادی است و حجم ترافیک را نشان می‌دهد.
- **IKEv2**: کلاینت داخلی iOS (`NEVPNManager`)، با EAP و رمز VPN حساب. تنظیمات رمزنگاری با سرور یکی است: AES-256-GCM، SHA-384 و گروه ۲۰، بدون PFS برای ESP.
- OpenVPN و AnyConnect در این نسخه نیستند. هر کدام موتور شخص ثالث لازم دارند. اپ‌های دیگر این دو را دارند.

## امکانات

- ورود و ثبت‌نام با نام کاربری و رمز.
- ورود با Apple (بومی) و ورود با Google (از طریق پنل).
- لینک «فراموشی رمز» که سایت را باز می‌کند (اگر ایمیل در پنل فعال باشد).
- لیست سرورها با پینگ، علاقه‌مندی، جستجو، مرتب‌سازی و گزینهٔ «بهترین».
- kill switch (`includeAllNetworks`) و اتصال خودکار هنگام باز شدن اپ.
- مدیریت دستگاه‌ها و حذف حساب، که App Store الزامی می‌داند.
- ۱۷ زبان (از `clients/i18n`)، راست‌به‌چپ برای فارسی و عربی، تم روشن و تیره.

## پیش‌نیازها (روی مک)

- Xcode 15 یا جدیدتر.
- Homebrew و این ابزارها:

  ```bash
  brew install xcodegen go
  ```

  Go برای ساخت بخش Go در WireGuardKit (`libwg-go.a`) لازم است.
- حساب Apple Developer. برای انتشار اپ VPN در App Store، اپل **حساب سازمانی (Organization)** می‌خواهد. حساب شخصی برای TestFlight داخلی و نصب روی دستگاه خودتان کافی است.

## ساخت

```bash
cd clients/ios
DEVELOPMENT_TEAM=ABCDE12345 xcodegen
open OpsVPN.xcodeproj
```

- `ABCDE12345` را با Team ID خودتان عوض کنید. آن را در developer.apple.com → Membership پیدا می‌کنید.
- اولین بار: **File → Packages → Resolve Package Versions**. بعد اسکیم **OpsVPN** را روی یک **آیفون واقعی** اجرا کنید. VPN روی شبیه‌ساز کار نمی‌کند.

## قابلیت‌ها در developer.apple.com

قابلیت‌های هر App ID را در **Identifiers** تنظیم کنید:

1. **`com.opsvpn.client`**:
   - Network Extensions
   - Personal VPN
   - App Groups (`group.com.opsvpn.client`)
   - Sign In with Apple
2. **`com.opsvpn.client.wireguard`**:
   - Network Extensions
   - App Groups (همان گروه)

با Automatic signing، Xcode پروفایل‌ها را خودش می‌سازد. گروه Keychain به قابلیت جداگانه نیاز ندارد.

## تنظیم پنل

- **ورود با Apple**:
  - در تنظیمات پنل، `com.opsvpn.client` را به **Apple client IDs** اضافه کنید.
  - اگر ورود با Apple روی سایت هم فعال است، Services ID سایت باید **اولین** مورد بماند و `com.opsvpn.client` بعد از آن بیاید. پنل برای ورود وب از اولین شناسه استفاده می‌کند.
- **ورود با Google**: از همان تنظیمات Google وب پنل استفاده می‌شود. برگشت به اپ با `opsvpn://auth` است.
- **آدرس‌ها**: در `OpsVPN/Info.plist` هستند (`OPSVPN_API_BASE_URL`، `OPSVPN_PANEL_API_URL`، `OPSVPN_WEBSITE_URL`).

## انتشار

1. در Xcode، `MARKETING_VERSION` و `CURRENT_PROJECT_VERSION` را در `project.yml` بالا ببرید و دوباره `xcodegen` بزنید.
2. **Product → Archive** و بعد **Distribute App → App Store Connect**.
3. در App Store Connect:
   - Privacy Policy URL را بگذارید: `https://opsvpn.live/privacy`.
   - برای بازبین یک حساب آزمایشی فعال بدهید.
   - توضیح دهید که اپ VPN است و چه داده‌ای جمع می‌کند. `PrivacyInfo.xcprivacy` در اپ هست.
4. اول TestFlight، بعد ارسال برای بررسی.

## ساختار

```
OpsVPN/App        AppModel (وضعیت اپ)، نقطهٔ شروع
OpsVPN/Core       API، Keychain و تنظیمات، ترجمه، ورود Apple و Google
OpsVPN/VPN        VPNController (WireGuard و IKEv2)، اندازه‌گیری پینگ
OpsVPN/UI         صفحه‌ها: ورود، خانه، مکان‌ها، تنظیمات
Shared            کد مشترک اپ و افزونه: Keychain تونل، آمار
Extensions/WireGuardTunnelExtension   PacketTunnelProvider
```

ترجمه‌ها را در `clients/i18n/strings` ویرایش کنید و `node clients/i18n/generate.mjs` را اجرا کنید. این اسکریپت `OpsVPN/Resources/i18n` را هم می‌سازد.
