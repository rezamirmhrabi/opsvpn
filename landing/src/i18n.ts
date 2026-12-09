/** Landing page copy. English and Persian; the visitor's browser language picks the default. */
const en = {
  'meta.title': 'OpsVPN — Private internet, one tap away',
  'meta.desc': 'Fast, private VPN with WireGuard, IKEv2, OpenVPN and Cisco. Apps for Android, iPhone, Windows, macOS, Chrome and Firefox.',
  'nav.features': 'Features',
  'nav.apps': 'Apps',
  'nav.pricing': 'Pricing',
  'nav.faq': 'FAQ',
  'nav.cta': 'Get OpsVPN',
  'nav.lang': 'فارسی',

  'hero.badge': 'WireGuard · IKEv2 · OpenVPN · Cisco',
  'hero.title1': 'Private internet,',
  'hero.title2': 'one tap away.',
  'hero.text': 'OpsVPN encrypts everything you do online and gets you past blocks — on fast servers, with four protocols and apps for every device you own.',
  'hero.cta': 'Get OpsVPN',
  'hero.cta2': 'See plans',
  'hero.t1': 'No activity logs',
  'hero.t2': 'Unlimited traffic',
  'hero.t3': 'Kill switch',

  'app.protected': 'Protected',
  'app.connecting': 'Connecting',
  'app.unprotected': 'Not protected',
  'app.h.protected': 'You are protected',
  'app.h.connecting': 'Connecting…',
  'app.h.unprotected': 'You are not protected',
  'app.tap': 'Tap to connect',
  'app.tapOff': 'Tap to disconnect',
  'app.protocol': 'Protocol',
  'app.ping': 'Ping',
  'app.down': 'Download',
  'app.time': 'Connected for',
  'float.ip': 'Your IP is hidden',
  'float.enc': 'AES-256 · ChaCha20',
  'float.ks': 'Kill switch on',

  'strip.title': 'Every standard protocol. Every platform.',

  'f.kicker': 'Why OpsVPN',
  'f.title': 'Built to stay fast, private and connected',
  'f.text': 'The things that matter when the network is hostile — and none of the clutter.',
  'f1.t': 'Fast by default',
  'f1.d': 'In-kernel WireGuard on well-connected servers. Most people notice no slowdown at all.',
  'f2.t': 'Gets through blocks',
  'f2.d': 'If one protocol is blocked, switch to another in a tap. Cisco and OpenVPN TCP look like ordinary HTTPS.',
  'f3.t': 'No activity logs',
  'f3.d': 'We never record the sites you visit or what you do there.',
  'f4.t': 'Kill switch',
  'f4.d': 'If the VPN drops, your traffic is blocked instead of leaking.',
  'f5.t': 'Private DNS & leak protection',
  'f5.d': 'DNS is answered inside the tunnel; WebRTC and DNS leaks are blocked in the browser.',
  'f6.t': 'Your devices, one account',
  'f6.d': 'Phone, laptop and browser at once. See every device and sign out the ones you don’t use.',
  'f.speed': 'Throughput',
  'f.protocols': 'Protocols',

  'how.kicker': 'Get started',
  'how.title': 'Online in under a minute',
  'how1.t': 'Pick a plan',
  'how1.d': 'Or start with the free trial in the app.',
  'how2.t': 'Install the app',
  'how2.d': 'Android, iPhone, Windows, macOS or your browser.',
  'how3.t': 'Tap connect',
  'how3.d': 'That’s it — you’re protected.',

  'loc.kicker': 'Servers',
  'loc.title': 'Where our servers are',
  'loc.text': 'One plan includes every location. Switch any time.',
  'loc.online': 'Online',

  'apps.kicker': 'Apps',
  'apps.title': 'OpsVPN on all your devices',
  'apps.text': 'Native apps with the same simple design everywhere.',
  'apps.get': 'Download',
  'apps.soon': 'Coming soon',
  'apps.android': 'Android',
  'apps.ios': 'iPhone & iPad',
  'apps.windows': 'Windows',
  'apps.macos': 'macOS',
  'apps.chrome': 'Chrome & Edge',
  'apps.firefox': 'Firefox',
  'apps.android.d': 'Android 8 and newer',
  'apps.ios.d': 'iOS 16 and newer',
  'apps.windows.d': 'Windows 10 and 11',
  'apps.macos.d': 'macOS 13 and newer',
  'apps.chrome.d': 'Browser extension',
  'apps.firefox.d': 'Browser extension',

  'price.kicker': 'Pricing',
  'price.title': 'Simple plans, everything included',
  'price.text': 'Every plan unlocks all servers, all protocols and unlimited traffic.',
  'price.perMonth': '/ month',
  'price.devices': 'devices at once',
  'price.device': 'device at once',
  'price.all': 'All servers & protocols',
  'price.unlimited': 'Unlimited traffic',
  'price.support': 'Human support',
  'price.buy': 'Get this plan',
  'price.save': 'Save',
  'price.week': '1 week',
  'price.weeks': '%n weeks',
  'price.month': '1 month',
  'price.months': '%n months',
  'price.year': '1 year',
  'price.years': '%n years',
  'price.days': '%n days',

  'faq.kicker': 'FAQ',
  'faq.title': 'Questions, answered',
  'q1': 'Does OpsVPN keep logs?',
  'a1': 'No. We don’t record your traffic, the sites you visit or your DNS queries. We only keep what is needed to run your account, such as your plan and how much data you used.',
  'q2': 'How many devices can I use?',
  'a2': 'It depends on your plan — the number is shown on every plan above. You can see and remove signed-in devices from any app.',
  'q3': 'What if a protocol does not connect?',
  'a3': 'Pick another one in the app’s settings. Cisco and OpenVPN TCP usually get through even on the strictest networks.',
  'q4': 'Will my internet get slower?',
  'a4': 'WireGuard adds very little overhead; on a good server most people notice no difference.',
  'q5': 'How do I pay or renew?',
  'a5': 'Choose a plan and follow the link — our support team activates or extends your account, no reinstalling needed.',

  'cta.title': 'Take back your internet.',
  'cta.text': 'Pick a plan and be protected in under a minute.',
  'cta.btn': 'Get OpsVPN',
  'cta.support': 'Talk to support',

  'footer.tag': 'Private. Fast. Yours.',
  'footer.product': 'Product',
  'footer.help': 'Help',
  'footer.contact': 'Contact',
  'footer.rights': 'All rights reserved.',
};

type Dict = Record<keyof typeof en, string>;

const fa: Dict = {
  'meta.title': 'OpsVPN — اینترنت آزاد و امن، با یک لمس',
  'meta.desc': 'وی‌پی‌ان سریع و امن با WireGuard، IKEv2، OpenVPN و Cisco. اپ برای اندروید، آیفون، ویندوز، مک، کروم و فایرفاکس.',
  'nav.features': 'ویژگی‌ها',
  'nav.apps': 'اپ‌ها',
  'nav.pricing': 'تعرفه‌ها',
  'nav.faq': 'سؤالات',
  'nav.cta': 'خرید اشتراک',
  'nav.lang': 'English',

  'hero.badge': 'WireGuard · IKEv2 · OpenVPN · Cisco',
  'hero.title1': 'اینترنت آزاد و امن،',
  'hero.title2': 'فقط با یک لمس.',
  'hero.text': 'OpsVPN همه‌ی ترافیک شما را رمزنگاری می‌کند و از فیلترینگ عبور می‌کند — با سرورهای پرسرعت، چهار پروتکل و اپ برای همه‌ی دستگاه‌هایتان.',
  'hero.cta': 'خرید اشتراک',
  'hero.cta2': 'دیدن تعرفه‌ها',
  'hero.t1': 'بدون ثبت فعالیت',
  'hero.t2': 'ترافیک نامحدود',
  'hero.t3': 'کیل‌سوئیچ',

  'app.protected': 'محافظت‌شده',
  'app.connecting': 'در حال اتصال',
  'app.unprotected': 'محافظت نشده',
  'app.h.protected': 'شما محافظت می‌شوید',
  'app.h.connecting': 'در حال اتصال…',
  'app.h.unprotected': 'شما محافظت نمی‌شوید',
  'app.tap': 'برای اتصال لمس کنید',
  'app.tapOff': 'برای قطع اتصال لمس کنید',
  'app.protocol': 'پروتکل',
  'app.ping': 'پینگ',
  'app.down': 'دانلود',
  'app.time': 'مدت اتصال',
  'float.ip': 'IP شما مخفی است',
  'float.enc': 'AES-256 · ChaCha20',
  'float.ks': 'کیل‌سوئیچ روشن',

  'strip.title': 'همه‌ی پروتکل‌های استاندارد. همه‌ی پلتفرم‌ها.',

  'f.kicker': 'چرا OpsVPN',
  'f.title': 'ساخته شده برای سرعت، حریم خصوصی و اتصال پایدار',
  'f.text': 'هر چیزی که در یک شبکه‌ی سخت‌گیر لازم دارید — بدون شلوغی.',
  'f1.t': 'سریع از همان اول',
  'f1.d': 'WireGuard روی سرورهای پرسرعت. بیشتر کاربران هیچ کندی‌ای حس نمی‌کنند.',
  'f2.t': 'عبور از فیلترینگ',
  'f2.d': 'اگر یک پروتکل بسته شد، با یک لمس پروتکل دیگری انتخاب کنید. Cisco و OpenVPN TCP شبیه HTTPS معمولی هستند.',
  'f3.t': 'بدون ثبت فعالیت',
  'f3.d': 'ما سایت‌هایی که باز می‌کنید و کارهایی که انجام می‌دهید را ثبت نمی‌کنیم.',
  'f4.t': 'کیل‌سوئیچ',
  'f4.d': 'اگر VPN قطع شود، اینترنت بسته می‌شود تا چیزی بیرون نرود.',
  'f5.t': 'DNS خصوصی و جلوگیری از نشت',
  'f5.d': 'DNS داخل تونل پاسخ داده می‌شود؛ نشت WebRTC و DNS در مرورگر مسدود است.',
  'f6.t': 'همه‌ی دستگاه‌ها، یک حساب',
  'f6.d': 'گوشی، لپ‌تاپ و مرورگر هم‌زمان. همه‌ی دستگاه‌ها را ببینید و هرکدام را نخواستید خارج کنید.',
  'f.speed': 'سرعت',
  'f.protocols': 'پروتکل‌ها',

  'how.kicker': 'شروع کنید',
  'how.title': 'کمتر از یک دقیقه تا اتصال',
  'how1.t': 'یک پلن انتخاب کنید',
  'how1.d': 'یا با دوره‌ی آزمایشی رایگان در اپ شروع کنید.',
  'how2.t': 'اپ را نصب کنید',
  'how2.d': 'اندروید، آیفون، ویندوز، مک یا مرورگر.',
  'how3.t': 'اتصال را بزنید',
  'how3.d': 'همین! شما محافظت می‌شوید.',

  'loc.kicker': 'سرورها',
  'loc.title': 'سرورهای ما کجا هستند',
  'loc.text': 'یک اشتراک برای همه‌ی لوکیشن‌ها. هر وقت خواستید عوض کنید.',
  'loc.online': 'آنلاین',

  'apps.kicker': 'اپ‌ها',
  'apps.title': 'OpsVPN روی همه‌ی دستگاه‌های شما',
  'apps.text': 'اپ‌های اختصاصی با همان طراحی ساده در همه‌جا.',
  'apps.get': 'دانلود',
  'apps.soon': 'به‌زودی',
  'apps.android': 'اندروید',
  'apps.ios': 'آیفون و آیپد',
  'apps.windows': 'ویندوز',
  'apps.macos': 'مک',
  'apps.chrome': 'کروم و اج',
  'apps.firefox': 'فایرفاکس',
  'apps.android.d': 'اندروید ۸ به بالا',
  'apps.ios.d': 'iOS ۱۶ به بالا',
  'apps.windows.d': 'ویندوز ۱۰ و ۱۱',
  'apps.macos.d': 'macOS ۱۳ به بالا',
  'apps.chrome.d': 'افزونه‌ی مرورگر',
  'apps.firefox.d': 'افزونه‌ی مرورگر',

  'price.kicker': 'تعرفه‌ها',
  'price.title': 'پلن‌های ساده، همه‌چیز در آن',
  'price.text': 'هر پلن شامل همه‌ی سرورها، همه‌ی پروتکل‌ها و ترافیک نامحدود است.',
  'price.perMonth': '/ ماه',
  'price.devices': 'دستگاه هم‌زمان',
  'price.device': 'دستگاه هم‌زمان',
  'price.all': 'همه‌ی سرورها و پروتکل‌ها',
  'price.unlimited': 'ترافیک نامحدود',
  'price.support': 'پشتیبانی واقعی',
  'price.buy': 'خرید این پلن',
  'price.save': 'تخفیف',
  'price.week': '۱ هفته',
  'price.weeks': '%n هفته',
  'price.month': '۱ ماه',
  'price.months': '%n ماه',
  'price.year': '۱ سال',
  'price.years': '%n سال',
  'price.days': '%n روز',

  'faq.kicker': 'سؤالات متداول',
  'faq.title': 'پاسخ سؤال‌های شما',
  'q1': 'آیا OpsVPN لاگ نگه می‌دارد؟',
  'a1': 'خیر. ترافیک، سایت‌هایی که باز می‌کنید و درخواست‌های DNS شما ثبت نمی‌شود. فقط چیزهایی که برای حسابتان لازم است مثل پلن و حجم مصرف نگه داشته می‌شود.',
  'q2': 'روی چند دستگاه می‌توانم استفاده کنم؟',
  'a2': 'بستگی به پلن دارد — تعداد روی هر پلن نوشته شده. از داخل هر اپ می‌توانید دستگاه‌های وارد‌شده را ببینید و حذف کنید.',
  'q3': 'اگر یک پروتکل وصل نشد چه کنم؟',
  'a3': 'از تنظیمات اپ پروتکل دیگری انتخاب کنید. Cisco و OpenVPN TCP معمولاً حتی در سخت‌ترین شبکه‌ها هم وصل می‌شوند.',
  'q4': 'سرعت اینترنتم کم می‌شود؟',
  'a4': 'WireGuard سربار بسیار کمی دارد؛ روی یک سرور خوب بیشتر کاربران تفاوتی حس نمی‌کنند.',
  'q5': 'چطور خرید یا تمدید کنم؟',
  'a5': 'پلن را انتخاب کنید و لینک را دنبال کنید — پشتیبانی حساب شما را فعال یا تمدید می‌کند، بدون نیاز به نصب دوباره.',

  'cta.title': 'اینترنت را پس بگیرید.',
  'cta.text': 'یک پلن انتخاب کنید و در کمتر از یک دقیقه محافظت شوید.',
  'cta.btn': 'خرید اشتراک',
  'cta.support': 'گفتگو با پشتیبانی',

  'footer.tag': 'امن. سریع. مال شما.',
  'footer.product': 'محصول',
  'footer.help': 'راهنما',
  'footer.contact': 'تماس',
  'footer.rights': 'همه‌ی حقوق محفوظ است.',
};

export type Key = keyof typeof en;
export type Lang = 'en' | 'fa';
const dicts: Record<Lang, Dict> = { en, fa };

const STORE = 'opsvpn-lang';
function initial(): Lang {
  try {
    const saved = localStorage.getItem(STORE);
    if (saved === 'en' || saved === 'fa') return saved;
  } catch {
    // storage blocked
  }
  return /^fa\b/i.test(navigator.language || '') ? 'fa' : 'en';
}

export let lang: Lang = initial();
export const t = (k: Key, n?: number) => {
  const s = dicts[lang][k] ?? en[k];
  return n === undefined ? s : s.replace('%n', fmtNum(n));
};
export const isRtl = () => lang === 'fa';
export function setLang(l: Lang) {
  lang = l;
  try {
    localStorage.setItem(STORE, l);
  } catch {
    // storage blocked
  }
}
export const fmtNum = (n: number, opts?: Intl.NumberFormatOptions) => n.toLocaleString(lang === 'fa' ? 'fa-IR' : 'en-US', opts);
