> This page describes the older kotoba command (v0.7). The maintained entry is [amu](https://github.com/kotoba-lang/amu#readme) (Apple Silicon macOS and x86_64 Linux only; no replacement for Intel Macs).

# Kotoba

> **الذكاء الاصطناعي كيتكتب بحرية. Kotoba كيرسم الحدود.**

**اللغات:** [الفهرس](../README.md) ·
[English](../../../README.md) ·
[Bahasa Indonesia](../id/README.md) ·
[Basa Jawa](../jv/README.md) ·
[Basa Sunda](../su/README.md) ·
[Español](../es/README.md) ·
[עברית](../he/README.md) ·
[한국어](../ko/README.md) ·
[Italiano](../it/README.md) ·
[العربية](../ar/README.md) ·
**الدارجة المغربية** ·
[المصرية](../arz/README.md) ·
[Deutsch](../de/README.md)

هاد الصفحة بالدارجة المغربية (BCP-47 `ar-MA`). العربية الفصحى:
[`ar`](../ar/README.md). المصرية / `ar-EG`: [`arz`](../arz/README.md).
بطاقة البداية ديال الموقع
[kotoba-lang.org/ar/](https://kotoba-lang.org/ar/) كاتبقى فصحى وما تبدّلاتش.

Kotoba لغة ومكدس حساب حدسي، تصريحي، وsecurity-first لوكلاء الذكاء
الاصطناعي — وللناس اللي كيديرو vibe-code معاهم.

**السوفتوير الموجود كيزيد الأمن حوالين البرنامج. Kotoba كيجعل الأمن خاصية
ديال الحساب كامل.**

صفحة GitHub هادي كتعاون تكمل **خدمة وحدة**: تثبّت CLI وتجمّع برنامج
مفحوص. [README](../../../README.md) بالإنجليزية كيبقى النظرة العامة.
العقود المعيارية كيبقاو ملفات إنجليزية كاتقراهم الآلة.

> **ملاحظة الترجمة.** ترجمة آلية. مراجعة متحدث أصلي: **ما تحققاتش**.
> الإنجليزية هي المصدر.

> **Language Release URL: HOLD.** `kotoba-lang/kotoba-lang` ما عندوش URL
> ديال Release اللغة. التاغات ديال CLI على
> [`kotoba-lang/kotoba`](https://github.com/kotoba-lang/kotoba) ربط تنفيذ،
> ماشي هاد الباب.

[kotoba-lang.org](https://kotoba-lang.org) · التنفيذ وCLI:
[`kotoba-lang/kotoba`](https://github.com/kotoba-lang/kotoba) ·
[بدا](getting-started.md)

```sh
brew tap kotoba-lang/kotoba
brew install kotoba
kotoba -e '(+ 1 2)'
```

هاد التعبير كيتبع نفس طريق التجميع المقبول بحال ملف. هادي راحة
compile-and-run، ماشي `eval` حر فوقت التشغيل.

## الخدمة الوحدة

1. ثبّت CLI (Homebrew ولا المثبّت اللي كيتأكد من checksum).
2. `kotoba selfhost check --json` — قبل غير جواب `valid` وقائمة المشاكل
   خاوية.
3. جمّع `hello.kotoba` وقبل غير جواب `emitted`.

الخطوات كاملة: [بدا مع Kotoba](getting-started.md).

## هاد الشي ماشي

- النشر المستضاف اللي كيتخلّص عليه **ما حيّ**. `kotoba deploy` اليوم ماشي
  نظير Deno Deploy تقدر تشريه.
- Kotoba على شكل Clojure؛ ماشي وعد بأن Clojure على JVM ولا ClojureScript
  كيفما كانو غادي يخدمو بلا تغيير.
- هاد الصفحة ما كتخترعش أرقام GMV ولا تبنّي الزبناء ولا تسريعات عامة.

بطاقات بداية الموقع اللي سبق تنشرات (بلا تغيير):
[हिन्दी](https://kotoba-lang.org/hi/) ·
[தமிழ்](https://kotoba-lang.org/ta/) ·
[简体中文](https://kotoba-lang.org/zh-Hans/) ·
[العربية](https://kotoba-lang.org/ar/) ·
[Українська](https://kotoba-lang.org/uk/) ·
[Español](https://kotoba-lang.org/es/) ·
[Français](https://kotoba-lang.org/fr/).
