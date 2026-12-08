/* بوصلة المذاكرة — كل الحسابات بتحصل في المتصفح.
   مفيش سيرفر، ومفيش إجابة بتطلع من جهازك، ومفيش أي طلب على الإنترنت. */
(function () {
  "use strict";

  var MODEL = window.MODEL;
  var QUESTIONS = window.QUESTIONS;
  var I18N = window.I18N || { ar: {}, en: {} };
  var lang = "ar";

  function t(key) {
    var d = I18N[lang] || {};
    if (d[key] !== undefined) return d[key];
    var fallback = (I18N.ar || {})[key];
    return fallback !== undefined ? fallback : key;
  }
  function fmt(key, vars) {
    return t(key).replace(/\{(\w+)\}/g, function (m, k) {
      return vars[k] !== undefined ? vars[k] : m;
    });
  }
  function lessonName(L) {
    if (!L) return "";
    return lang === "en" ? (L.lesson_name_en || L.lesson_name_ar) : (L.lesson_name_ar || L.lesson_name_en);
  }
  function qText(q) { return q[lang] || q.ar; }

  if (!MODEL || !QUESTIONS) {
    document.body.insertAdjacentHTML("beforeend",
      "<p style='padding:18px;color:#b4472e'>" + t("dataError") + "</p>");
    return;
  }

  var lessons = QUESTIONS.lessons || [];
  var byId = {};
  QUESTIONS.questions.forEach(function (q) { byId[q.question_id] = q; });

  var state = { answers: {}, mastery: {} };
  var flow = { idx: 0, asked: 0, cap: 3, minN: 3, lastM: null, perLesson: {}, total: 0 };

  var prior = MODEL.prior || {};
  var SD_T = prior.sd_theta || 1.0;
  var SD_G = prior.sd_gamma || 2.0;
  var CAL_A = prior.calib_a || 1.0;
  var CAL_B = prior.calib_b || 0.0;

  function $(id) { return document.getElementById(id); }
  function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }
  function diffOf(qid) {
    return MODEL.items[qid] !== undefined ? MODEL.items[qid] : MODEL.default_difficulty;
  }

  /* ---------- تقدير المستوى ----------
     θ: قدرة الطالب من كل إجاباته (MAP بأولي N(0, SD_T)).
     γ: إزاحة الدرس من إجابات الدرس (MAP بأولي N(0, SD_G)).
     دالة info بترجع كمان دقة التقدير، ومنها بنطلع المدى المحتمل. */
  function thetaFit(pairs) {
    var prec = 1 / (SD_T * SD_T), th = 0, h = prec, step;
    for (var it = 0; it < 60; it++) {
      var g = prec * th; h = prec;
      for (var i = 0; i < pairs.length; i++) {
        var p = sigmoid(th - pairs[i].d);
        g += p - pairs[i].y; h += p * (1 - p);
      }
      step = g / h; th -= step;
      if (Math.abs(step) < 1e-9) break;
    }
    return { theta: th, sd: Math.sqrt(1 / h) };
  }

  function gammaFit(pairs, theta) {
    var prec = 1 / (SD_G * SD_G), gm = 0, h = prec, step;
    for (var it = 0; it < 60; it++) {
      var g = prec * gm; h = prec;
      for (var i = 0; i < pairs.length; i++) {
        var p = sigmoid(theta + gm - pairs[i].d);
        g += p - pairs[i].y; h += p * (1 - p);
      }
      step = g / h; gm -= step;
      if (Math.abs(step) < 1e-9) break;
    }
    return { gamma: gm, sd: Math.sqrt(1 / h) };
  }

  function answeredPairs(exceptLessonId) {
    var out = [];
    QUESTIONS.questions.forEach(function (q) {
      var a = state.answers[q.question_id];
      if (a === undefined || a === null) return;
      if (exceptLessonId && q.lesson_id === exceptLessonId) return;
      out.push({ qid: q.question_id, d: diffOf(q.question_id), y: a === q.answer ? 1 : 0 });
    });
    return out;
  }

  function masteryOfLesson(lessonId) {
    var L = MODEL.lessons[lessonId];
    var all = answeredPairs(null);
    var inLesson = all.filter(function (p) { return L.items.indexOf(p.qid) >= 0; });
    var tf = thetaFit(all);
    var gf = gammaFit(inLesson, tf.theta);
    var z = tf.theta + gf.gamma - L.mean_difficulty;
    var sdZ = Math.sqrt(tf.sd * tf.sd + gf.sd * gf.sd);
    var val = sigmoid(CAL_A * z + CAL_B);
    var lo = sigmoid(CAL_A * (z - sdZ) + CAL_B);
    var hi = sigmoid(CAL_A * (z + sdZ) + CAL_B);
    return { value: val, lo: Math.min(lo, val), hi: Math.max(hi, val), n: inLesson.length, z: z, sd: sdZ };
  }

  /* ---------- الكويز التكيفي ----------
     السؤال اللي بعده = السؤال اللي احتمال الإجابة الصح عليه أقرب لـ 50%،
     لأنه بيدي أكتر معلومة عن التقدير الحالي. */
  function remainingFor(lessonId) {
    return MODEL.lessons[lessonId].items.filter(function (qid) {
      return state.answers[qid] === undefined;
    });
  }

  function pickNext(lessonId) {
    var th = thetaFit(answeredPairs(null)).theta;
    var rest = remainingFor(lessonId);
    rest.sort(function (a, b) {
      return Math.abs(sigmoid(th - diffOf(a)) - 0.5) - Math.abs(sigmoid(th - diffOf(b)) - 0.5);
    });
    return rest[0];
  }

  /* ---------- العرض ---------- */
  function renderQuestion() {
    if (flow.idx >= lessons.length) { finishQuiz(); return; }
    var L = lessons[flow.idx];
    var qid = pickNext(L.lesson_id);
    if (!qid) { nextLesson(); return; }
    var q = byId[qid];
    var box = $("quiz");
    box.innerHTML = "";

    var head = document.createElement("div");
    head.className = "qhead";
    head.innerHTML = "<b>" + lessonName(L) + "</b> · " +
      fmt("qHeadFmt", { q: flow.asked + 1, k: (flow.perLesson[L.lesson_id] || 0) + 1 });
    box.appendChild(head);

    var d = document.createElement("div");
    d.className = "q";
    var p = document.createElement("p");
    p.textContent = qText(q).question;
    d.appendChild(p);

    ["a", "b", "c", "d"].forEach(function (k) {
      var lab = document.createElement("label");
      lab.className = "opt";
      var inp = document.createElement("input");
      inp.type = "radio"; inp.name = qid; inp.value = k;
      inp.addEventListener("change", function () {
        lab.classList.add("sel");
        setTimeout(function () { answer(qid, k); }, 120);
      });
      lab.appendChild(inp);
      lab.appendChild(document.createTextNode(qText(q)[k]));
      d.appendChild(lab);
    });
    box.appendChild(d);

    $("counter").textContent = fmt("counterFmt", { i: flow.idx + 1, n: lessons.length, q: flow.asked });
    var frac = (flow.idx + ((flow.perLesson[L.lesson_id] || 0) / flow.cap)) / lessons.length;
    $("progressFill").style.width = Math.min(100, Math.round(frac * 100)) + "%";
  }

  function nextLesson() {
    flow.idx += 1;
    flow.lastM = null;
    renderQuestion();
  }

  function answer(qid, opt) {
    var L = lessons[flow.idx];
    state.answers[qid] = opt;
    flow.asked += 1;
    flow.perLesson[L.lesson_id] = (flow.perLesson[L.lesson_id] || 0) + 1;

    var m = masteryOfLesson(L.lesson_id).value;
    var n = flow.perLesson[L.lesson_id];
    var changed = flow.lastM === null ? 1 : Math.abs(m - flow.lastM);
    flow.lastM = m;

    /* بنوقف الدرس لما التقدير يثبت (تغيّر أقل من ٤ نقاط بعد ٥ أسئلة)
       أو لما نوصل لحد الأسئلة المختار، أو لما أسئلة الدرس تخلص. */
    var stable = (n >= 5 && changed < 0.04);
    if (n >= flow.cap || stable || !remainingFor(L.lesson_id).length) { nextLesson(); }
    else { renderQuestion(); }
  }

  function finishQuiz() {
    $("quiz").innerHTML = "";
    $("counter").textContent = fmt("finishFmt", { n: flow.asked });
    $("progressFill").style.width = "100%";
    setTimeout(function () {
      $("quizCard").classList.add("hide");
      document.body.classList.remove("quiz-mode");
    }, 900);
    renderMastery();
    $("result").classList.remove("hide");
    buildPlan();
    $("planCard").classList.remove("hide");
    $("result").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderMastery() {
    var box = $("mastery");
    box.innerHTML = "";
    state.mastery = {};
    lessons.forEach(function (l) {
      var m = masteryOfLesson(l.lesson_id);
      state.mastery[l.lesson_id] = m;
      var pct = Math.round(m.value * 100);
      var lo = Math.round(m.lo * 100), hi = Math.round(m.hi * 100);

      var wrap = document.createElement("div");
      wrap.className = "lesson";
      var top = document.createElement("div");
      top.className = "top";
      var name = document.createElement("span");
      name.textContent = lessonName(l);
      var val = document.createElement("span");
      val.innerHTML = "<b>" + pct + "%</b> <span class='rng'>" + fmt("rangeFmt", { lo: lo, hi: hi }) + "</span>";
      top.appendChild(name); top.appendChild(val);

      var bar = document.createElement("div");
      bar.className = "bar" + (pct < 50 ? " low" : "");
      var band = document.createElement("span");
      band.className = "band";
      band.style.insetInlineStart = lo + "%";
      band.style.width = Math.max(2, hi - lo) + "%";
      var mark = document.createElement("span");
      mark.className = "mark";
      mark.style.insetInlineStart = "calc(" + pct + "% - 2px)";
      bar.appendChild(band); bar.appendChild(mark);

      wrap.appendChild(top); wrap.appendChild(bar);
      box.appendChild(wrap);
    });
  }

  /* ---------- الخطة ----------
     وزن كل درس = (١ − مستواه)، والساعات بتتوزع بالنسبة دي بحد أدنى نص ساعة،
     والجدول بيمشي يوم بيوم من الأضعف للأقوى. */
  function masteryVal(l) {
    var m = state.mastery[l.lesson_id];
    return m ? m.value : 0.5;
  }

  function buildPlan() {
    var days = Math.max(1, parseInt($("days").value, 10) || 1);
    var perDay = Math.max(0.5, parseFloat($("hours").value) || 1);
    var totalUnits = Math.round(days * perDay * 2);   /* نص ساعة = وحدة */
    var total = totalUnits / 2;

    /* الدروس من الأضعف للأقوى */
    var ranked = lessons.slice().sort(function (a, b) { return masteryVal(a) - masteryVal(b); });
    /* لو الوقت مش كفاية لكل الدروس، نركّز على أضعفها */
    var nCover = Math.min(ranked.length, Math.max(1, totalUnits));
    var chosen = ranked.slice(0, nCover);
    var dropped = ranked.length - chosen.length;

    var items = chosen.map(function (l) { return { lesson: l, w: Math.max(0.05, 1 - masteryVal(l)) }; });
    var sumW = items.reduce(function (s, x) { return s + x.w; }, 0) || 1;

    /* توزيع بالوحدات، والمجموع لازم يساوي الوقت المتاح بالظبط */
    var units = items.map(function (x) { return Math.max(1, Math.round((x.w / sumW) * totalUnits)); });
    var sum = units.reduce(function (a, b) { return a + b; }, 0);
    var guard = 0;
    while (sum > totalUnits && guard++ < 500) {
      var big = units.indexOf(Math.max.apply(null, units));
      if (units[big] <= 1) break;
      units[big] -= 1; sum -= 1;
    }
    while (sum < totalUnits && guard++ < 500) {
      var wi = 0;
      for (var i = 1; i < items.length; i++) { if (items[i].w > items[wi].w) wi = i; }
      units[wi] += 1; sum += 1;
      items[wi].w *= 0.9;
    }

    var alloc = items.map(function (x, i) { return { lesson: x.lesson, h: units[i] / 2 }; });

    /* جدول يوم بيوم: من الأضعف للأقوى، وبسقف لكل درس في اليوم */
    var left = alloc.map(function (x) { return { lesson: x.lesson, h: x.h }; });
    var perLessonDay = Math.max(0.5, Math.floor(perDay * 0.6 * 2) / 2);
    var rows = [];
    for (var d = 1; d <= days; d++) {
      var room = perDay;
      left.sort(function (a, b) { return b.h - a.h; });
      for (var k = 0; k < left.length && room > 0.24; k++) {
        if (left[k].h <= 0.24) continue;
        var take = Math.min(room, left[k].h, perLessonDay);
        take = Math.round(take * 2) / 2;
        if (take <= 0) continue;
        rows.push({ day: d, name: lessonName(left[k].lesson), h: take });
        left[k].h = Math.round((left[k].h - take) * 2) / 2;
        room = Math.round((room - take) * 2) / 2;
      }
    }
    left.filter(function (x) { return x.h > 0.24; }).forEach(function (x) {
      rows.push({ day: days, name: lessonName(x.lesson), h: x.h });
    });

    var tbody = $("planTable").querySelector("tbody");
    tbody.innerHTML = "";
    rows.forEach(function (r) {
      var tr = document.createElement("tr");
      var td1 = document.createElement("td");
      td1.className = "day"; td1.textContent = fmt("dayCellFmt", { d: r.day });
      var td2 = document.createElement("td");
      td2.textContent = r.name;
      var td3 = document.createElement("td");
      td3.className = "hours"; td3.textContent = fmt("hoursCellFmt", { h: r.h });
      tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3);
      tbody.appendChild(tr);
    });

    var box = $("planSummary");
    box.innerHTML = "";
    var p = document.createElement("p");
    var txt = fmt("planTotalFmt", { h: total, d: dayWord(days) });
    txt += dropped > 0 ? fmt("planDroppedFmt", { n: nCover }) : t("planAll");
    p.textContent = txt;
    box.appendChild(p);

    var ul = document.createElement("ul");
    ul.className = "prio";
    ranked.slice(0, 2).forEach(function (l, i) {
      var li = document.createElement("li");
      li.innerHTML = (i === 0 ? "<b>" + t("prioFirst") + "</b> " : t("prioNext") + " ") + lessonName(l);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return { rows: rows, total: total, alloc: alloc, dropped: dropped };
  }

  function dayWord(n) {
    if (lang === "en") return n === 1 ? "1 day" : n + " days";
    if (n === 1) return "يوم واحد";
    if (n === 2) return "يومين";
    if (n <= 10) return n + " أيام";
    return n + " يوم";
  }

  function updateTotal() {
    var days = Math.max(1, parseInt($("days").value, 10) || 1);
    var perDay = Math.max(0.5, parseFloat($("hours").value) || 1);
    $("total").textContent = Math.round(days * perDay * 10) / 10;
  }

  function startQuiz() {
    var mode = document.querySelector('input[name=mode]:checked');
    var quick = !mode || mode.value === "quick";
    flow = { idx: 0, asked: 0, cap: quick ? 3 : 10, minN: quick ? 3 : 5, lastM: null, perLesson: {}, total: QUESTIONS.questions.length };
    state.answers = {};
    $("timeCard").classList.add("hide");
    $("quizCard").classList.remove("hide");
    document.body.classList.add("quiz-mode");
    renderQuestion();
  }

  function applyLang(next) {
    lang = next === "en" ? "en" : "ar";
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
    document.title = t("title");
    var meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", t("desc"));
    document.querySelectorAll("[data-i18n]").forEach(function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
    document.querySelectorAll("[data-i18n-html]").forEach(function (el) { el.innerHTML = t(el.getAttribute("data-i18n-html")); });
    document.querySelectorAll("[data-i18n-aria]").forEach(function (el) { el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria"))); });
    document.querySelectorAll(".lang-switch button").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-lang") === lang);
    });
    updateTotal();
    var quizVisible = !$("quizCard").classList.contains("hide");
    var resultVisible = !$("result").classList.contains("hide");
    if (quizVisible && !resultVisible && flow.total) { renderQuestion(); }
    if (resultVisible) { renderMastery(); buildPlan(); }
  }

  function init() {
    $("start").addEventListener("click", startQuiz);
    document.querySelectorAll(".lang-switch button").forEach(function (b) {
      b.addEventListener("click", function () { applyLang(b.getAttribute("data-lang")); });
    });
    $("days").addEventListener("input", updateTotal);
    $("hours").addEventListener("input", updateTotal);
    $("print").addEventListener("click", function () { window.print(); });
    $("again").addEventListener("click", function () { location.reload(); });
    applyLang("ar");
    window.APP_READY = true;
  }

  /* للاختبار الآلي */
  window.__app = { state: state, flow: function () { return flow; }, mastery: masteryOfLesson, plan: buildPlan, setLang: applyLang, lang: function () { return lang; } };

  init();
})();
