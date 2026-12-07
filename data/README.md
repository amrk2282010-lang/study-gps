# فولدر البيانات

| الملف | إيه ده | مولَّد بإيه |
|---|---|---|
| `questions.csv` | 60 سؤال في 6 دروس (10 لكل درس). الأعمدة: `lesson_id, lesson_name, question_id, question, option_a..option_d, answer`. مفتاح الإجابة متوزّع بالتساوي على a/b/c/d. | مكتوب بإيدنا |
| `questions.js` | نفس الأسئلة بصيغة بيقراها المتصفح. | `tools/export_model.py` |
| `model_params_pooled.json` | صعوبة كل سؤال اللي طلعت من التدريب + إعدادات المعايرة. | `tools/train_pooled.py` |
| `model_params.json` | نفس الحاجة من النسخة البسيطة (قدرة واحدة للطالب، من غير إزاحة درس). | `tools/train.py` |
| `model.js` | الموديل المصدَّر اللي الصفحة بتقراه. | `tools/export_model.py` |
| `demo_responses.csv` | **بيانات محاكاة** — 40 طالب وهمي، 1912 إجابة. مش طلاب حقيقيين. | `tools/simulate_students.py` |
| `sim_params.json` | الباراميترات الحقيقية اللي المحاكاة استخدمتها (قدرة كل طالب، صعوبة كل سؤال)، عشان نقدر نتأكد إن الموديل بيقدّر صح. | `tools/simulate_students.py` |
| `metrics_pooled.json` | تقييم الموديل اللي الموقع بيستخدمه (leave-one-out داخل الدرس، تقسيم مجمّع بالطالب). | `tools/train_pooled.py` |
| `metrics.json` | تقييم النسخة البسيطة. | `tools/train.py` |
| `metrics_adaptive.json` | مقارنة الاختيار الذكي للأسئلة بالترتيب الثابت. | `tools/eval_adaptive.py` |
| `metrics_mastery.json` | دقة تقدير مستوى الدرس مقارنة بأبسط تقدير. | `tools/eval_mastery.py` |

## البيانات محاكاة — يعني إيه بالظبط

`tools/simulate_students.py` بيعمل 40 طالب وهمي، كل واحد له قدرة عشوائية وإزاحة لكل درس، وبيجاوب على نسبة من الأسئلة. الإجابة بتتحدد باحتمال `sigmoid(قدرة + إزاحة الدرس − صعوبة السؤال)` مع شوية تخمين وغلط. البذرة ثابتة (20261206)، فالناتج بيتكرر بالظبط.

**ليه محاكاة؟** عشان المشروع يشتغل من أول مرة من غير ما يحتاج بيانات حد. **الأرقام اللي طالعة منها مش دليل** على أداء الموديل مع طلاب حقيقيين، ومكتوب كده في الـ README وفي ورقة العرض.

## إزاي تجيب بيانات حقيقية

من صفحة `collect.html`. كل واحد يجاوب وينزّل ملف CSV بالأعمدة دي بالظبط:

```
student_id,lesson_id,question_id,correct,seconds
s01,quad,quad1,1,42
```

`correct` = 1 لو الإجابة صح و0 لو غلط. `student_id` كود مش اسم حقيقي، ومهم إنه يبقى ثابت لكل طالب عشان التقسيم المجمّع.

بعد ما تجمع الملفات، حطها كلها في ملف واحد باسم `demo_responses.csv` (أو غيّر الاسم في السكريبت)، وشغّل:

```bash
python tools/train_pooled.py
python tools/export_model.py
python tools/eval_mastery.py
```

متحطش أي بيانات شخصية (اسم، رقم تليفون، إيميل) في الملفات دي.
