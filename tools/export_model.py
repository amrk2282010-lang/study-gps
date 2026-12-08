# -*- coding: utf-8 -*-
"""
بيحوّل نتيجة التدريب لملفات جاهزة للمتصفح (مفيش سيرفر ومفيش fetch،
فالصفحة بتشتغل حتى لو فتحتها من الملف على جهازك من غير إنترنت).

التشغيل:  python tools/export_model.py
المخرجات: data/model.js  و  data/questions.js
"""
import csv, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def dump_js(path, var_name, obj):
    with open(path, "w", encoding="utf-8") as f:
        f.write("/* ملف مولَّد تلقائيًا من tools/export_model.py — متعدّلوش بإيدك. */\n")
        f.write("window.%s = " % var_name)
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write(";\n")


def main():
    with open(os.path.join(ROOT, "data", "questions.csv"), encoding="utf-8") as f:
        qs = list(csv.DictReader(f))
    params = json.load(open(os.path.join(ROOT, "data", "model_params_pooled.json"), encoding="utf-8"))
    metrics = json.load(open(os.path.join(ROOT, "data", "metrics_pooled.json"), encoding="utf-8"))
    items = params["items"]
    default_d = round(sum(items.values()) / len(items), 4)

    lessons = {}
    for q in qs:
        l = lessons.setdefault(q["lesson_id"], {"lesson_id": q["lesson_id"],
                                                "lesson_name_ar": q["lesson_name_ar"],
                                                "lesson_name_en": q["lesson_name_en"], "items": []})
        l["items"].append(q["question_id"])
    for l in lessons.values():
        l["mean_difficulty"] = round(sum(items.get(i, default_d) for i in l["items"]) / len(l["items"]), 4)

    model = {"version": 1, "type": "1pl_irt_partial_pooling",
             "prior": params.get("prior", {"sd_theta": 1.0, "sd_gamma": 2.0}),
             "default_difficulty": default_d,
             "items": items,
             "lessons": lessons,
             "trained_on": "simulated responses (see data/README.md) - not real students",
             "metrics": metrics}

    dump_js(os.path.join(ROOT, "data", "model.js"), "MODEL", model)
    items_out = []
    for q in qs:
        items_out.append({
            "lesson_id": q["lesson_id"],
            "question_id": q["question_id"],
            "answer": q["answer"],
            "ar": {"question": q["question_ar"],
                   "a": q["a_ar"], "b": q["b_ar"], "c": q["c_ar"], "d": q["d_ar"]},
            "en": {"question": q["question_en"],
                   "a": q["a_en"], "b": q["b_en"], "c": q["c_en"], "d": q["d_en"]},
        })
    dump_js(os.path.join(ROOT, "data", "questions.js"), "QUESTIONS",
            {"lessons": list(lessons.values()), "questions": items_out})
    print("data/model.js:", len(items), "items |", len(lessons), "lessons | default_d", default_d)
    print("data/questions.js:", len(qs), "questions")


if __name__ == "__main__":
    main()
