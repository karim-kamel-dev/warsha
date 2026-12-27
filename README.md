# ورشة — مرجع الميكانيكا 3D

تطبيق ويب لدراسة الماكينات ثلاثية الأبعاد: تفتح الماكينة، تدوّرها، تضغط على أي قطعة فتظهر باسمها ووظيفتها وأعراض تلفها. فيه تفكيك بأربع مراحل، ومقطع، وتشغيل بيحرّك الكرنك والبساتم والكامات، و١٣ درس عربي مرتب.

## الملفات

| ملف | إيه ده |
|---|---|
| `index.html` | الصفحة والواجهة |
| `style.css` | التنسيق |
| `app.js` | المشغّل ثلاثي الأبعاد (three.js) + التفاعل |
| `lessons.js` | الدروس الـ١٣ |
| `machine.json` | محتوى الماكينة: ٦١ قطعة، ٨ أنظمة، نص عربي |
| `rig.json` | بيانات التفكيك والحركة (bones / kin / palette) |
| `engine.glb` | الموديل |
| `index.json` | قائمة الماكينات |
| `three.module.js` + بقية `*.js` | three.js 0.169 وملحقاته |
| `CREDITS.md` | الحقوق |

## تشغيل محلي

```
python3 -m http.server 8000
```

## إضافة ماكينة جديدة

حط `machine.json` + `rig.json` + `model.glb` جديدين في فولدر، وأضف سطر في `index.json`. الكود بيقرا السكيما، مفيش كود جديد.

## السكيما

```json
{ "id":"engine", "title_ar":"...", "title_en":"...", "model":"engine.glb",
  "systems":[{"id":"bottom","name_ar":"الجزء السفلي","tip":"...","subs":[]}],
  "parts":[{"id":"crankshaft","mesh":["crank"],"name_ar":"...","name_en":"...","system":"bottom",
            "order":0,"layer":3,"function":"...","failure":"...","location":"...","recognize":"...",
            "view":"low_i","images":{"iso":"parts/crankshaft__iso.png"}}] }
```
