# -*- coding: utf-8 -*-
"""
تقييم اللي الصفحة بتقوله فعلًا: هل تقدير مستوى الدرس قريب من أداء الطالب الحقيقي فيه؟

الطريقة (زي اللي بيحصل في الصفحة بالظبط):
- بنمشي على طالب طالب من الطلاب المحجوزين (اللي الموديل ما اتدربش عليهم).
- بنمشي على دروسه بالترتيب، وفي كل درس بناخد أول 3 إجابات كأنها الكويز.
- بنقدّر مستوى الدرس من الـ3 إجابات + كل إجابات الدروس اللي فاتت (زي الصفحة).
- بنقارن التقدير بنسبة إجاباته الصح في باقي أسئلة الدرس (اللي ما استخدمناش في التقدير).
- بنقارن كمان بأبسط تقدير: نسبة إجابات الطالب الصح في كل حاجة.

التشغيل:  python tools/eval_mastery.py
المخرجات: data/metrics_mastery.json
"""
import csv, json, math, os, random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED, TEST_FRACTION = 7, 0.2
K_QUIZ = 3
MIN_REST = 2
PRIOR_SD_THETA, PRIOR_SD_GAMMA = 1.0, 2.0


def sigmoid(x):
    if x < -35: return 1e-15
    if x > 35: return 1 - 1e-15
    return 1.0 / (1.0 + math.exp(-x))


def theta_map(pairs, d):
    th, prec = 0.0, 1.0 / PRIOR_SD_THETA ** 2
    for _ in range(60):
        g, h = prec * th, prec
        for qi, y in pairs:
            p = sigmoid(th - d[qi]); g += p - y; h += p * (1 - p)
        step = g / h; th -= step
        if abs(step) < 1e-9: break
    return th


def gamma_map(pairs, theta, d):
    gm, prec = 0.0, 1.0 / PRIOR_SD_GAMMA ** 2
    for _ in range(60):
        g, h = prec * gm, prec
        for qi, y in pairs:
            p = sigmoid(theta + gm - d[qi]); g += p - y; h += p * (1 - p)
        step = g / h; gm -= step
        if abs(step) < 1e-9: break
    return gm


def main():
    qs = list(csv.DictReader(open(os.path.join(ROOT, "data", "questions.csv"), encoding="utf-8")))
    lesson_of = {q["question_id"]: q["lesson_id"] for q in qs}
    lessons = []
    for q in qs:
        if q["lesson_id"] not in lessons:
            lessons.append(q["lesson_id"])
    mean_d = {}
    params = json.load(open(os.path.join(ROOT, "data", "model_params_pooled.json"), encoding="utf-8"))
    d = params["items"]
    prior = params.get("prior", {})
    cal_a, cal_b = prior.get("calib_a", 1.0), prior.get("calib_b", 0.0)
    for l in lessons:
        ds = [q["question_id"] for q in qs if q["lesson_id"] == l]
        mean_d[l] = sum(d[i] for i in ds) / len(ds)

    resp = list(csv.DictReader(open(os.path.join(ROOT, "data", "demo_responses.csv"), encoding="utf-8")))
    for r in resp: r["correct"] = int(r["correct"])
    students = sorted({r["student_id"] for r in resp})
    rnd = random.Random(SEED); sh = students[:]; rnd.shuffle(sh)
    n_test = max(1, int(round(len(students) * TEST_FRACTION)))
    test = sorted(sh[:n_test])

    rows = []
    for s in test:
        mine = [r for r in resp if r["student_id"] == s]
        by_lesson = {}
        for r in mine: by_lesson.setdefault(r["lesson_id"], []).append(r)
        overall_acc = sum(r["correct"] for r in mine) / len(mine)
        answered = []          # الإجابات اللي الطالب جاوبها في الدروس اللي خلصها
        for l in lessons:
            rs = by_lesson.get(l)
            if not rs or len(rs) < K_QUIZ + MIN_REST:
                continue
            head, rest = rs[:K_QUIZ], rs[K_QUIZ:]
            pairs_now = [(r["question_id"], r["correct"]) for r in head]
            th = theta_map(answered + pairs_now, d)
            gm = gamma_map(pairs_now, th, d)
            mastery = sigmoid(cal_a * (th + gm - mean_d[l]) + cal_b)
            observed = sum(r["correct"] for r in rest) / len(rest)
            rows.append({"student": s, "lesson": l, "predicted": round(mastery, 4),
                         "observed": round(observed, 4), "baseline": round(overall_acc, 4),
                         "n_rest": len(rest)})
            answered += pairs_now

    n = len(rows)
    def mae(key):
        return round(sum(abs(r[key] - r["observed"]) for r in rows) / n, 4)
    def corr(key):
        xs = [r[key] for r in rows]; ys = [r["observed"] for r in rows]
        mx, my = sum(xs) / n, sum(ys) / n
        num = sum((a - mx) * (b - my) for a, b in zip(xs, ys))
        den = math.sqrt(sum((a - mx) ** 2 for a in xs) * sum((b - my) ** 2 for b in ys))
        return round(num / den, 4) if den else None
    out = {"data": {"students": len(test), "cases": n, "k_quiz": K_QUIZ,
                    "evaluation": "held-out students, first 3 answers per lesson used to estimate, rest used to score",
                    "is_simulated": True},
           "model_mastery": {"mae": mae("predicted"), "corr": corr("predicted")},
           "baseline_student_average": {"mae": mae("baseline"), "corr": corr("baseline")},
           "cases_detail": rows}
    json.dump(out, open(os.path.join(ROOT, "data", "metrics_mastery.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    print("cases:", n)
    print("model   MAE %.4f  corr %s" % (mae("predicted"), corr("predicted")))
    print("baseline MAE %.4f  corr %s" % (mae("baseline"), corr("baseline")))


if __name__ == "__main__":
    main()
