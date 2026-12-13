/* ============================================================
   كلماتي — منطق الموقع
   التقدّم والملاحظات محفوظين في localStorage على المتصفح نفسه.
   ============================================================ */
(function () {
    'use strict';

    var KEY = 'kalamy.progress.v1';
    var MASTERED_BOX = 3;
    var MAX_BOX = 5;
    var KIND = { verb: 'فعل', noun: 'اسم', adj: 'صفة', phrase: 'تعبير' };

    var storageOk = true;
    var state = null;
    var study = null;
    var quiz = null;
    var lessonView = null;
    var noteDrafts = {};
    var noteSavedId = null;
    var searchTerm = '';
    var resetArmed = false;

    // ---------- أدوات ----------

    function esc(value) {
        return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    function emptyState() {
        return { points: 0, streak: 0, lastDay: '', words: {}, notes: {}, lessons: {} };
    }

    function todayKey() {
        var d = new Date();
        var m = String(d.getMonth() + 1).padStart(2, '0');
        var day = String(d.getDate()).padStart(2, '0');
        return d.getFullYear() + '-' + m + '-' + day;
    }

    function daysBetween(from, to) {
        if (!from) return 99;
        var a = Date.parse(from + 'T00:00:00');
        var b = Date.parse(to + 'T00:00:00');
        if (isNaN(a) || isNaN(b)) return 99;
        return Math.round((b - a) / 86400000);
    }

    function shuffle(items) {
        var copy = items.slice();
        for (var i = copy.length - 1; i > 0; i -= 1) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = copy[i];
            copy[i] = copy[j];
            copy[j] = tmp;
        }
        return copy;
    }

    function pct(part, total) {
        if (!total) return 0;
        return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
    }

    function wordById(id) {
        for (var i = 0; i < WORDS.length; i += 1) {
            if (WORDS[i].id === id) return WORDS[i];
        }
        return null;
    }

    function statOf(id) {
        var s = state.words[id];
        if (!s || typeof s !== 'object') return { seen: 0, right: 0, wrong: 0, box: 0 };
        return {
            seen: +s.seen || 0,
            right: +s.right || 0,
            wrong: +s.wrong || 0,
            box: +s.box || 0
        };
    }

    function lessonStat(id) {
        var s = state.lessons[id];
        if (!s || typeof s !== 'object') return { done: false, right: 0, wrong: 0 };
        return { done: !!s.done, right: +s.right || 0, wrong: +s.wrong || 0 };
    }

    function masteredCount() {
        var n = 0;
        for (var i = 0; i < WORDS.length; i += 1) {
            if (statOf(WORDS[i].id).box >= MASTERED_BOX) n += 1;
        }
        return n;
    }

    function studiedCount() {
        var n = 0;
        for (var i = 0; i < WORDS.length; i += 1) {
            if (statOf(WORDS[i].id).seen > 0) n += 1;
        }
        return n;
    }

    // ---------- الحفظ ----------

    function saveState() {
        try {
            localStorage.setItem(KEY, JSON.stringify(state));
            storageOk = true;
        } catch (e) {
            storageOk = false;
        }
    }

    function loadState() {
        var base = emptyState();
        try {
            var raw = localStorage.getItem(KEY);
            if (!raw) return base;
            var p = JSON.parse(raw) || {};
            return {
                points: +p.points || 0,
                streak: +p.streak || 0,
                lastDay: typeof p.lastDay === 'string' ? p.lastDay : '',
                words: p.words && typeof p.words === 'object' ? p.words : {},
                notes: p.notes && typeof p.notes === 'object' ? p.notes : {},
                lessons: p.lessons && typeof p.lessons === 'object' ? p.lessons : {}
            };
        } catch (e) {
            storageOk = false;
            return base;
        }
    }

    // ---------- التسجيل ----------

    function recordWord(id, correct, points) {
        var today = todayKey();
        var s = statOf(id);
        var gap = daysBetween(state.lastDay, today);
        state.streak = gap === 0 ? state.streak : gap === 1 ? state.streak + 1 : 1;
        state.lastDay = today;
        state.points += correct ? points : 0;
        state.words[id] = {
            seen: s.seen + 1,
            right: s.right + (correct ? 1 : 0),
            wrong: s.wrong + (correct ? 0 : 1),
            box: correct ? Math.min(MAX_BOX, s.box + 1) : 0
        };
        saveState();
    }

    function recordLesson(id, correct, total) {
        var s = lessonStat(id);
        var right = s.right + (correct ? 1 : 0);
        var wrong = s.wrong + (correct ? 0 : 1);
        state.points += correct ? 10 : 0;
        state.lessons[id] = { done: s.done || right + wrong >= total, right: right, wrong: wrong };
        saveState();
    }

    function startLessonRecord(id) {
        var s = lessonStat(id);
        state.lessons[id] = { done: s.done, right: 0, wrong: 0 };
        saveState();
    }

    // ---------- المذاكرة ----------

    function studyOrder() {
        return shuffle(WORDS).sort(function (a, b) {
            var sa = statOf(a.id);
            var sb = statOf(b.id);
            return sa.box - sb.box || sa.seen - sb.seen;
        });
    }

    function currentStudyWord() {
        return study.order[study.index] || null;
    }

    function revealBlock(word) {
        return '<div class="reveal">' +
            '<div class="ar">' + esc(word.ar) + '</div>' +
            (word.arDetail ? '<p class="ar-detail">' + esc(word.arDetail) + '</p>' : '') +
            '<p class="ex">' + esc(word.ex) + '</p>' +
            '<p class="ex-ar">' + esc(word.exAr) + '</p>' +
            '</div>';
    }

    function photoBlock(word) {
        if (word.photo) {
            return '<figure class="photo"><img src="' + esc(word.photo) + '" alt="' + esc(word.photoAlt || 'صفحة الكتاب لكلمة ' + word.en) + '">' +
                '<figcaption class="note">صفحة الكتاب</figcaption></figure>';
        }
        return '<div class="photo empty">مكان صورة الصفحة من الكتاب</div>';
    }

    function noteBlock(word, savedNote) {
        var draft = noteDrafts[word.id] !== undefined ? noteDrafts[word.id] : savedNote;
        var justSaved = noteSavedId === word.id && draft.trim() === savedNote.trim();
        return '<div class="note-box">' +
            '<label class="note-label" for="note-input">عايز أفهم إيه في الكلمة دي؟</label>' +
            '<textarea class="note-input" id="note-input" data-word="' + esc(word.id) + '" rows="3" placeholder="اكتب سؤالك أو اللي مش واضح لك">' + esc(draft) + '</textarea>' +
            '<div class="note-actions">' +
            '<button class="btn ghost small" data-action="save-note" data-word="' + esc(word.id) + '">احفظ الملاحظة</button>' +
            (justSaved ? '<span class="saved">اتحفظت</span>' : '') +
            '</div></div>';
    }

    function viewStudy() {
        var word = currentStudyWord();
        if (!word) {
            return '<section class="card">' +
                '<p class="step">خلصت الكلمات اللي في القائمة</p>' +
                '<p class="note">راجعهم في الاختبار، أو ابدأ الجولة من الأول.</p>' +
                '<button class="btn primary" data-action="study-restart">ابدأ من الأول</button>' +
                '</section>';
        }
        var st = statOf(word.id);
        return '<section class="card">' +
            '<div class="step">كلمة ' + (study.index + 1) + ' من ' + study.order.length + '</div>' +
            '<div class="bar"><i style="width:' + pct(study.index, study.order.length) + '%"></i></div>' +
            '<div class="word">' + esc(word.en) + '</div>' +
            '<div class="pos">' + KIND[word.kind] + '</div>' +
            '<p class="def">' + esc(word.def) + '</p>' +
            (study.revealed ? revealBlock(word) : '<button class="btn ghost" data-action="reveal">شوف المعنى بالعربي</button>') +
            photoBlock(word) +
            noteBlock(word, state.notes[word.id] || '') +
            '<div class="row2">' +
            '<button class="btn" data-action="know" data-v="1">أعرفها</button>' +
            '<button class="btn ghost" data-action="know" data-v="0">لسه صعبة</button>' +
            '</div>' +
            '<p class="note">ظهرت لك ' + st.seen + ' مرة، صح ' + st.right + ' وغلط ' + st.wrong + '.</p>' +
            '</section>';
    }

    // ---------- الاختبار ----------

    function pickQuizWords(count) {
        var pool = WORDS.map(function (w) {
            var s = statOf(w.id);
            var weight = s.seen === 0 ? 3 : Math.max(1, MAX_BOX - s.box) + s.wrong;
            return { w: w, weight: weight };
        });
        var picked = [];
        while (picked.length < Math.min(count, pool.length)) {
            var total = pool.reduce(function (sum, row) { return sum + row.weight; }, 0);
            var target = Math.random() * total;
            var index = 0;
            for (; index < pool.length - 1; index += 1) {
                target -= pool[index].weight;
                if (target <= 0) break;
            }
            picked.push(pool[index].w);
            pool.splice(index, 1);
        }
        return picked;
    }

    function makeQuestion(word, ask) {
        var answer = ask === 'en2ar' ? word.ar : word.en;
        var others = WORDS.filter(function (w) {
            if (w.id === word.id) return false;
            return ask === 'en2ar' ? w.ar !== word.ar : w.en !== word.en;
        });
        var distractors = shuffle(others).slice(0, 3).map(function (w) {
            return ask === 'en2ar' ? w.ar : w.en;
        });
        return { word: word, ask: ask, answer: answer, options: shuffle([answer].concat(distractors)) };
    }

    function startQuiz() {
        quiz = {
            questions: pickQuizWords(10).map(function (w, i) {
                return makeQuestion(w, i % 2 === 0 ? 'en2ar' : 'ar2en');
            }),
            index: 0,
            picked: null,
            right: 0,
            answered: 0,
            missed: [],
            retried: {}
        };
    }

    function viewQuiz() {
        if (!quiz) startQuiz();
        var q = quiz.questions[quiz.index];
        if (!q) {
            var missedHtml = '';
            if (quiz.missed.length) {
                missedHtml = '<p class="ask">كلمات ترجع لها:</p><ul>' +
                    quiz.missed.map(function (id) {
                        var w = wordById(id);
                        return w ? '<li><span style="direction:ltr;display:inline-block">' + esc(w.en) + '</span> — ' + esc(w.ar) + '</li>' : '';
                    }).join('') + '</ul>';
            }
            return '<section class="card">' +
                '<p class="step">خلصت الجولة</p>' +
                '<div class="big-num">' + quiz.right + ' / ' + quiz.answered + '</div>' +
                '<p class="note">' + (quiz.right === quiz.answered ? 'كل الإجابات صح. كده تمام.' : 'الكلمات اللي غلطت فيها بترجعلك تاني في الجولة الجاية.') + '</p>' +
                missedHtml +
                '<button class="btn" data-action="quiz-restart">جولة جديدة</button>' +
                '</section>';
        }

        var head = q.ask === 'en2ar'
            ? '<div class="word">' + esc(q.word.en) + '</div><div class="pos">' + KIND[q.word.kind] + '</div>' +
              '<p class="def">' + esc(q.word.def) + '</p><p class="ask">إيه معناها بالعربي؟</p>'
            : '<div class="ar-big">' + esc(q.word.ar) + '</div><p class="ask">إيه الكلمة الإنجليزية اللي معناها كده؟</p>';

        var options = q.options.map(function (option, i) {
            var cls = 'opt';
            if (quiz.picked !== null && option === q.answer) cls += ' correct';
            else if (quiz.picked === option) cls += ' wrong';
            return '<button class="' + cls + '" data-action="opt" data-i="' + i + '"' + (quiz.picked !== null ? ' disabled' : '') + '>' + esc(option) + '</button>';
        }).join('');

        var feedback = '';
        if (quiz.picked !== null) {
            var ok = quiz.picked === q.answer;
            feedback = '<div class="fb ' + (ok ? 'ok' : 'bad') + '">' +
                '<b>' + (ok ? 'صح' : 'غلط') + '</b>' +
                '<div class="fb-word"><span style="direction:ltr;display:inline-block">' + esc(q.word.en) + '</span> — ' + esc(q.word.ar) + '</div>' +
                '<p class="def">' + esc(q.word.def) + '</p>' +
                '<p class="ex">' + esc(q.word.ex) + '</p>' +
                '<p class="ex-ar">' + esc(q.word.exAr) + '</p>' +
                '<button class="btn" data-action="qnext">' + (quiz.index + 1 < quiz.questions.length ? 'السؤال اللي بعده' : 'شوف النتيجة') + '</button>' +
                '</div>';
        }

        return '<section class="card">' +
            '<div class="step">سؤال ' + (quiz.index + 1) + ' من ' + quiz.questions.length + '</div>' +
            '<div class="bar"><i style="width:' + pct(quiz.index, quiz.questions.length) + '%"></i></div>' +
            head +
            '<div class="opts">' + options + '</div>' +
            feedback +
            '</section>';
    }

    // ---------- القواعد ----------

    function lessonById(id) {
        for (var i = 0; i < LESSONS.length; i += 1) {
            if (LESSONS[i].id === id) return LESSONS[i];
        }
        return null;
    }

    function viewLessons() {
        if (lessonView) {
            var lesson = lessonById(lessonView.id);
            if (lesson) return viewLessonDetail(lesson);
            lessonView = null;
        }
        var list = LESSONS.map(function (lesson) {
            var st = lessonStat(lesson.id);
            var total = lesson.questions.length;
            return '<button class="lesson" data-action="open-lesson" data-id="' + esc(lesson.id) + '">' +
                '<span class="lesson-en">' + esc(lesson.title) + '</span>' +
                '<span class="lesson-ar">' + esc(lesson.titleAr) + '</span>' +
                '<span class="lesson-sum">' + esc(lesson.summary) + '</span>' +
                '<span class="tag' + (st.done ? ' done' : '') + '">' + (st.done ? 'خلصتها · ' + st.right + ' من ' + total : total + ' أسئلة') + '</span>' +
                '</button>';
        }).join('');
        return '<p class="note">اختار درس. كل درس فيه القاعدة والأمثلة، وبعده أسئلة تحفّظك.</p>' +
            '<div class="lessons">' + list + '</div>';
    }

    function viewLessonDetail(lesson) {
        var total = lesson.questions.length;

        if (lessonView.step === 0) {
            return '<section class="card">' +
                '<button class="back" data-action="lesson-close">رجوع للدروس</button>' +
                '<div class="lesson-title">' + esc(lesson.title) + '</div>' +
                '<div class="ar">' + esc(lesson.titleAr) + '</div>' +
                '<p class="note">' + esc(lesson.summary) + '</p>' +
                '<div class="form">' + esc(lesson.form) + '</div>' +
                '<ul class="rules">' + lesson.rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' +
                '<p class="ask">أمثلة</p>' +
                '<div class="examples">' + lesson.examples.map(function (ex) {
                    return '<div class="ex-row"><p class="ex">' + esc(ex.en) + '</p><p class="ex-ar">' + esc(ex.ar) + '</p></div>';
                }).join('') + '</div>' +
                '<button class="btn" data-action="lesson-start">ابدأ الأسئلة (' + total + ')</button>' +
                '</section>';
        }

        var q = lesson.questions[lessonView.step - 1];
        if (!q) {
            return '<section class="card">' +
                '<p class="step">خلصت الدرس</p>' +
                '<div class="big-num">' + lessonView.right + ' / ' + total + '</div>' +
                '<p class="note">' + (lessonView.right === total ? 'كل الأسئلة صح. جرّب الدرس اللي بعده.' : 'راجع القاعدة فوق، وجرّب الدرس تاني.') + '</p>' +
                '<button class="btn" data-action="lesson-again">عيد الدرس</button>' +
                '<button class="btn ghost" data-action="lesson-close">رجوع للدروس</button>' +
                '</section>';
        }

        var options = q.options.map(function (option, i) {
            var cls = 'opt';
            if (lessonView.picked !== null && option === q.answer) cls += ' correct';
            else if (lessonView.picked === option) cls += ' wrong';
            return '<button class="' + cls + '" data-action="lopt" data-i="' + i + '"' + (lessonView.picked !== null ? ' disabled' : '') + '>' + esc(option) + '</button>';
        }).join('');

        var feedback = '';
        if (lessonView.picked !== null) {
            var ok = lessonView.picked === q.answer;
            feedback = '<div class="fb ' + (ok ? 'ok' : 'bad') + '">' +
                '<b>' + (ok ? 'صح' : 'الصح: ' + esc(q.answer)) + '</b>' +
                '<p class="ex-ar" style="margin-top:6px">' + esc(q.why) + '</p>' +
                '<button class="btn" data-action="lnext">' + (lessonView.step < total ? 'السؤال اللي بعده' : 'شوف النتيجة') + '</button>' +
                '</div>';
        }

        return '<section class="card">' +
            '<button class="back" data-action="lesson-close">رجوع للدروس</button>' +
            '<div class="step">' + esc(lesson.titleAr) + ' · سؤال ' + lessonView.step + ' من ' + total + '</div>' +
            '<div class="bar"><i style="width:' + pct(lessonView.step - 1, total) + '%"></i></div>' +
            '<p class="def" style="font-size:20px">' + esc(q.prompt) + '</p>' +
            '<div class="opts">' + options + '</div>' +
            feedback +
            '</section>';
    }

    // ---------- الكلمات ----------

    function wordRows() {
        var needle = searchTerm.trim().toLowerCase();
        var list = needle
            ? WORDS.filter(function (w) {
                return w.en.toLowerCase().indexOf(needle) !== -1 ||
                    w.ar.indexOf(searchTerm.trim()) !== -1 ||
                    w.def.toLowerCase().indexOf(needle) !== -1;
            })
            : WORDS;
        if (!list.length) return '<p class="note">مفيش كلمة بالشكل ده.</p>';
        return list.map(function (w) {
            return '<div class="wrow">' +
                '<div class="wrow-head"><span class="wrow-en">' + esc(w.en) + '</span><span class="pos">' + KIND[w.kind] + '</span></div>' +
                '<div class="wrow-ar">' + esc(w.ar) + '</div>' +
                '<div class="wrow-def">' + esc(w.def) + '</div>' +
                '</div>';
        }).join('');
    }

    function viewWords() {
        return '<section class="card">' +
            '<input class="search" id="search" type="search" placeholder="دوّر على كلمة" value="' + esc(searchTerm) + '" autocomplete="off">' +
            '<div id="wordlist">' + wordRows() + '</div>' +
            '</section>';
    }

    // ---------- التقدّم ----------

    function viewProgress() {
        var mastered = masteredCount();
        var studied = studiedCount();
        var lessonsHtml = LESSONS.map(function (lesson) {
            var st = lessonStat(lesson.id);
            return '<div class="lesson static">' +
                '<span class="lesson-en">' + esc(lesson.title) + '</span>' +
                '<span class="lesson-ar">' + esc(lesson.titleAr) + '</span>' +
                '<span class="tag' + (st.done ? ' done' : '') + '">' +
                (st.done ? 'خلصتها · ' + st.right + ' من ' + lesson.questions.length : 'لسه ما خلصتهاش') + '</span>' +
                '</div>';
        }).join('');

        var wordsHtml = WORDS.map(function (w) {
            var s = statOf(w.id);
            var dots = '';
            for (var n = 1; n <= MAX_BOX; n += 1) {
                dots += '<span class="dot' + (n <= s.box ? ' on' : '') + '"></span>';
            }
            return '<div class="wrow">' +
                '<div class="wrow-head"><span class="wrow-en">' + esc(w.en) + '</span><span class="dots">' + dots + '</span></div>' +
                '<div class="wrow-ar">' + esc(w.ar) + '</div>' +
                '<div class="wrow-def">صح ' + s.right + ' · غلط ' + s.wrong + '</div>' +
                '</div>';
        }).join('');

        return '<section class="card">' +
            '<div class="stats">' +
            '<div class="stat"><b>' + state.points + '</b><span>نقطة</span></div>' +
            '<div class="stat"><b>' + state.streak + '</b><span>يوم متواصل</span></div>' +
            '<div class="stat"><b>' + mastered + '/' + WORDS.length + '</b><span>كلمة اتقنتها</span></div>' +
            '</div>' +
            '<div class="bar tall"><i style="width:' + pct(mastered, WORDS.length) + '%"></i></div>' +
            '<p class="note">اتقنت ' + mastered + ' من ' + WORDS.length + ' كلمة. جرّبت ' + studied + ' كلمة لحد دلوقتي.</p>' +
            '</section>' +
            '<section class="card">' +
            '<p class="ask">القواعد</p><div class="lessons">' + lessonsHtml + '</div>' +
            '</section>' +
            '<section class="card">' +
            '<p class="ask">الكلمات</p>' + wordsHtml +
            '<button class="btn ' + (resetArmed ? 'danger' : 'ghost') + '" data-action="reset">' +
            (resetArmed ? 'اضغط تاني عشان تمسح كل التقدّم' : 'امسح التقدّم') + '</button>' +
            '</section>';
    }

    // ---------- الهيكل ----------

    function route() {
        var hash = location.hash.replace(/^#/, '');
        return hash || '/';
    }

    function tab(path, label) {
        var on = route() === path ? ' class="on"' : '';
        return '<a href="#' + path + '"' + on + '>' + label + '</a>';
    }

    function render() {
        var r = route();
        var view;
        if (r === '/lessons') view = viewLessons();
        else if (r === '/quiz') view = viewQuiz();
        else if (r === '/words') view = viewWords();
        else if (r === '/progress') view = viewProgress();
        else view = viewStudy();

        document.getElementById('app').innerHTML =
            '<header class="top">' +
            '<div class="brand"><span class="mark">ك</span><div><h1>كلماتي</h1><p class="sub">إنجليزي بالعربي</p></div></div>' +
            '<div class="chips"><span class="chip">' + state.points + ' نقطة</span><span class="chip">' + state.streak + ' يوم</span></div>' +
            '</header>' +
            (storageOk ? '' : '<div class="warn">المتصفح مانع الحفظ، فالتقدّم هيضيع لما تقفل الصفحة.</div>') +
            '<main class="main">' + view + '</main>' +
            '<nav class="tabs">' + tab('/', 'مذاكرة') + tab('/lessons', 'قواعد') + tab('/quiz', 'اختبار') + tab('/words', 'الكلمات') + tab('/progress', 'تقدّمي') + '</nav>' +
            '<footer class="foot">تقدّمك وملاحظاتك محفوظين على المتصفح ده بس.</footer>';
    }

    // ---------- الأحداث ----------

    document.addEventListener('click', function (event) {
        var el = event.target.closest ? event.target.closest('[data-action]') : null;
        if (!el) return;
        var action = el.getAttribute('data-action');

        if (action === 'reveal') {
            study.revealed = true;
            render();
            return;
        }

        if (action === 'know') {
            var word = currentStudyWord();
            if (word) {
                recordWord(word.id, el.getAttribute('data-v') === '1', 5);
                study.index += 1;
                study.revealed = false;
            }
            render();
            return;
        }

        if (action === 'study-restart') {
            study = { order: studyOrder(), index: 0, revealed: false };
            render();
            return;
        }

        if (action === 'save-note') {
            var id = el.getAttribute('data-word');
            var draft = noteDrafts[id] !== undefined ? noteDrafts[id] : (state.notes[id] || '');
            draft = draft.trim();
            if (draft) state.notes[id] = draft;
            else delete state.notes[id];
            noteDrafts[id] = draft;
            noteSavedId = id;
            saveState();
            render();
            return;
        }

        if (action === 'opt') {
            if (quiz && quiz.picked === null) {
                var q = quiz.questions[quiz.index];
                var option = q.options[parseInt(el.getAttribute('data-i'), 10)];
                var correct = option === q.answer;
                quiz.picked = option;
                quiz.answered += 1;
                recordWord(q.word.id, correct, 10);
                if (correct) {
                    quiz.right += 1;
                } else {
                    if (quiz.missed.indexOf(q.word.id) === -1) quiz.missed.push(q.word.id);
                    if (!quiz.retried[q.word.id]) {
                        quiz.retried[q.word.id] = true;
                        quiz.questions.push(makeQuestion(q.word, q.ask === 'en2ar' ? 'ar2en' : 'en2ar'));
                    }
                }
                render();
            }
            return;
        }

        if (action === 'qnext') {
            quiz.index += 1;
            quiz.picked = null;
            render();
            return;
        }

        if (action === 'quiz-restart') {
            startQuiz();
            render();
            return;
        }

        if (action === 'open-lesson') {
            var lessonId = el.getAttribute('data-id');
            startLessonRecord(lessonId);
            lessonView = { id: lessonId, step: 0, picked: null, right: 0 };
            render();
            return;
        }

        if (action === 'lesson-start') {
            lessonView.step = 1;
            render();
            return;
        }

        if (action === 'lopt') {
            if (lessonView && lessonView.picked === null) {
                var lesson = lessonById(lessonView.id);
                var lq = lesson.questions[lessonView.step - 1];
                var loption = lq.options[parseInt(el.getAttribute('data-i'), 10)];
                var lok = loption === lq.answer;
                lessonView.picked = loption;
                if (lok) lessonView.right += 1;
                recordLesson(lessonView.id, lok, lesson.questions.length);
                render();
            }
            return;
        }

        if (action === 'lnext') {
            lessonView.step += 1;
            lessonView.picked = null;
            render();
            return;
        }

        if (action === 'lesson-again') {
            startLessonRecord(lessonView.id);
            lessonView.step = 1;
            lessonView.picked = null;
            lessonView.right = 0;
            render();
            return;
        }

        if (action === 'lesson-close') {
            lessonView = null;
            render();
            return;
        }

        if (action === 'reset') {
            if (resetArmed) {
                state = emptyState();
                saveState();
                resetArmed = false;
                noteDrafts = {};
                noteSavedId = null;
                quiz = null;
                lessonView = null;
                study = { order: studyOrder(), index: 0, revealed: false };
            } else {
                resetArmed = true;
            }
            render();
        }
    });

    document.addEventListener('input', function (event) {
        var el = event.target;
        if (el && el.id === 'note-input') {
            noteDrafts[el.getAttribute('data-word')] = el.value;
            return;
        }
        if (el && el.id === 'search') {
            searchTerm = el.value;
            var list = document.getElementById('wordlist');
            if (list) list.innerHTML = wordRows();
        }
    });

    window.addEventListener('hashchange', function () {
        resetArmed = false;
        render();
        window.scrollTo(0, 0);
    });

    // ---------- البداية ----------

    state = loadState();
    study = { order: studyOrder(), index: 0, revealed: false };
    render();
})();
