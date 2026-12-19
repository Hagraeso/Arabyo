// Arabyo: the parents' icon, the adult gate and the parents' area.
//
// Icon: a small round button, class pa-icon, with an inline drawing and no
// text, fixed in the top right corner. It shows on the start screen, in the
// game and on the child picker. Its place in the stacking (above the game,
// the picker and the corner button, below the letters board) is set only in
// css/style.css; this file never hides, moves or watches the icon because of
// the letters board. When ArabyoProgress.backupDue() is true the icon carries
// a small dot (no text); refresh() updates it at start and whenever the gate
// or the area closes.
//
// A tap does nothing while ArabyoWhereGame.isBusy() is true. Otherwise it
// notes whether the picker (.cp-root) is shown, ends any round with
// ArabyoWhereGame.toStart() and opens the gate.
//
// Gate (pa-gate): asks for the product of two numbers from 6 to 9, written as
// words. A right answer (Western, Arabic-Indic or Persian digits) opens the
// area; a wrong or empty answer clears the field and shows a new question.
// No sound, no lockout, nothing stored.
//
// Area (pa-root): the children section (names, animals, add, rename, change
// animal, delete, progress, level). A child with an empty name is first asked
// for a name.
// Backup: a section below the children list saves exportBackup() as a JSON
// file; when backupDue() is true a reminder line above the list saves too.
// Restore reads a chosen file on the device only; nothing is uploaded.
// Home Screen: on iPad/iPhone outside the Home Screen, js/home-screen.js adds its steps below the reminder line.
// Travel: js/offline.js adds its download section below the backup section.
//
// Level change: the level button of a child row opens an editor in that row
// listing the level numbers of content/levels.json, in file order; the
// child's current level (from childSummary) is marked and cannot be chosen.
// Choosing another level asks for confirmation, then calls
// ArabyoProgress.setStartLevel(id, n, level numbers) and nothing else.
//
// Progress view: the Progress button of a child row opens that child's
// progress view inside the area, in place of the children list; Back returns
// to the list. It is read only: the rules are loaded once with loadRules()
// (null if that fails), each level file named in content/levels.json is
// fetched (a level file that fails is left out, with console.warn), and the
// view shows only what ArabyoProgress.childSummary() returns. It writes
// nothing. Each word is its photo and a play button; the Arabic word is played
// on one shared Audio element as a Blob URL, after a silent WAV played inside
// the tap (as in js/where-game.js). Only one sound plays at a time; Back,
// opening another view and closing the area stop it.
// When the area closes the picker or the corner button is set through
// window.ArabyoChildren (showPicker, hidePicker, refresh) only; this file
// never creates or removes .cp-root or .cp-corner itself.
//
// The gate and the area close after 5 minutes without pointerdown,
// touchstart, keydown or input. Every text is in TEXT below, in Arabic
// (Modern Standard Arabic without tashkeel: these screens are for adults)
// and Swedish. The language is kept in localStorage 'arabyo-parent-lang'.
// Nothing leaves the device. Any failure is logged with console.warn only.
(function () {
  'use strict';

  var LANG_KEY = 'arabyo-parent-lang';
  var IDLE_MS = 5 * 60 * 1000;
  var NAME_MAX = 30;
  var ANIMALS = ['cat', 'dog', 'duck', 'elephant', 'fish', 'lion'];
  var MAX_CHILDREN = ANIMALS.length;
  var PHOTO_DIR = 'content/level-0/photos/';
  var ANIMAL_RE = /^[a-z0-9-]+$/;
  var PALETTE = ['#7cc4b0', '#f4a259', '#ffd23f', '#9ec1e8', '#e88fa0', '#b8d98a'];
  var IDLE_EVENTS = ['pointerdown', 'touchstart', 'keydown', 'input'];

  // Every text of the gate and the area.
  var TEXT = {
    numbers: {
      ar: ['ستة', 'سبعة', 'ثمانية', 'تسعة'],
      sv: ['sex', 'sju', 'åtta', 'nio']
    },
    question: { ar: 'اكتب ناتج {a} في {b}', sv: 'Skriv svaret på {a} gånger {b}' },
    otherLang: { ar: 'Svenska', sv: 'العربية' },
    answer: { ar: 'الناتج', sv: 'Svar' },
    confirm: { ar: 'تأكيد', sv: 'Bekräfta' },
    close: { ar: 'إغلاق', sv: 'Stäng' },
    title: { ar: 'مكان الأب والأم', sv: 'Föräldrarnas sida' },
    children: { ar: 'الأطفال', sv: 'Barnen' },
    firstName: { ar: 'ما اسم هذا الطفل؟', sv: 'Vad heter barnet?' },
    name: { ar: 'الاسم', sv: 'Namn' },
    nameRule: { ar: 'اكتب اسما من 1 إلى 30 حرفا.', sv: 'Skriv ett namn med 1 till 30 tecken.' },
    animalRule: { ar: 'اختر حيوانا.', sv: 'Välj ett djur.' },
    chooseAnimal: { ar: 'اختر حيوانا', sv: 'Välj ett djur' },
    save: { ar: 'حفظ', sv: 'Spara' },
    cancel: { ar: 'إلغاء', sv: 'Avbryt' },
    add: { ar: 'إضافة طفل', sv: 'Lägg till ett barn' },
    max: { ar: 'وصل عدد الأطفال إلى الحد الأقصى، ستة أطفال.', sv: 'Högsta antalet barn, sex, är nått.' },
    rename: { ar: 'تغيير الاسم', sv: 'Byt namn' },
    animal: { ar: 'تغيير الحيوان', sv: 'Byt djur' },
    del: { ar: 'حذف', sv: 'Radera' },
    deleteSentence: {
      ar: 'سيحذف تقدم {name} ولن يعود إلا من نسخة احتياطية. اكتب اسم الطفل للتأكيد.',
      sv: '{name}s framsteg raderas och kan bara återställas från en säkerhetskopia. Skriv barnets namn för att bekräfta.'
    },
    noMatch: { ar: 'الاسم غير مطابق.', sv: 'Namnet stämmer inte.' },
    noChildren: { ar: 'لا يمكن عرض الأطفال الآن.', sv: 'Barnen kan inte visas just nu.' },
    progressBtn: { ar: 'التقدم', sv: 'Framsteg' },
    back: { ar: 'رجوع', sv: 'Tillbaka' },
    currentLevel: { ar: 'المستوى الحالي', sv: 'Nuvarande nivå' },
    levelN: { ar: 'المستوى {n}', sv: 'Nivå {n}' },
    finished: { ar: 'المستويات المكتملة', sv: 'Avklarade nivåer' },
    noneYet: { ar: 'لا يوجد بعد', sv: 'Inga än' },
    skipped: { ar: 'تخطاه ولي الأمر', sv: 'Hoppades över av förälder' },
    learned: { ar: 'كلمات تعلمها', sv: 'Inlärda ord' },
    learning: { ar: 'كلمات يتعلمها الآن', sv: 'Ord som övas' },
    help: { ar: 'كلمات تحتاج مساعدة', sv: 'Ord som behöver hjälp' },
    noWords: { ar: 'لا توجد كلمات بعد', sv: 'Inga ord än' },
    lastPlayed: { ar: 'آخر يوم لعب', sv: 'Senast spelat' },
    notPlayed: { ar: 'لم يلعب بعد', sv: 'Har inte spelat än' },
    week: { ar: 'أيام اللعب هذا الأسبوع', sv: 'Speldagar denna vecka' },
    stars: { ar: 'النجوم', sv: 'Stjärnor' },
    listen: { ar: 'استمع', sv: 'Lyssna' },
    backupHeading: { ar: 'النسخة الاحتياطية', sv: 'Säkerhetskopia' },
    backupSave: { ar: 'احفظ نسخة', sv: 'Spara en kopia' },
    backupFail: { ar: 'تعذر حفظ النسخة.', sv: 'Kopian kunde inte sparas.' },
    backupDays: {
      ar: 'آخر نسخة احتياطية منذ {d} يوما. احفظ نسخة الآن؟',
      sv: 'Senaste säkerhetskopian är {d} dagar gammal. Spara en kopia nu?'
    },
    backupNever: { ar: 'لم تحفظ نسخة بعد', sv: 'Ingen kopia sparad än' },
    restoreBtn: { ar: 'استرجع من ملف', sv: 'Återställ från fil' },
    notBackup: { ar: 'هذا الملف ليس نسخة احتياطية من Arabyo.', sv: 'Filen är inte en säkerhetskopia från Arabyo.' },
    backupDate: { ar: 'تاريخ النسخة', sv: 'Kopians datum' },
    inFile: { ar: 'الأطفال في الملف', sv: 'Barn i filen' },
    noName: { ar: 'بدون اسم', sv: 'Utan namn' },
    replace: {
      ar: 'سيستبدل التقدم الحالي على هذا الجهاز بالتقدم الموجود في الملف. هل توافق؟',
      sv: 'Framstegen på den här enheten ersätts med framstegen i filen. Vill du fortsätta?'
    },
    restored: { ar: 'تم استرجاع التقدم.', sv: 'Framstegen har återställts.' },
    levelBtn: { ar: 'تغيير المستوى', sv: 'Byt nivå' },
    chooseLevel: { ar: 'اختر المستوى', sv: 'Välj nivå' },
    levelsFail: { ar: 'لا يمكن عرض المستويات الآن.', sv: 'Nivåerna kan inte visas just nu.' },
    ok: { ar: 'موافق', sv: 'Fortsätt' },
    forward: {
      ar: 'سيبدأ {name} من المستوى {n}. ستفتح المستويات التي قبله. هل توافق؟',
      sv: '{name} börjar på nivå {n}. Nivåerna före öppnas. Vill du fortsätta?'
    },
    backward: {
      ar: 'سيبدأ {name} من المستوى {n}. لن يحذف أي تقدم. هل توافق؟',
      sv: '{name} börjar på nivå {n}. Inga framsteg raderas. Vill du fortsätta?'
    },
    months: {
      ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
        'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
      sv: ['januari', 'februari', 'mars', 'april', 'maj', 'juni',
        'juli', 'augusti', 'september', 'oktober', 'november', 'december']
    },
    animals: {
      ar: { cat: 'قطة', dog: 'كلب', duck: 'بطة', elephant: 'فيل', fish: 'سمكة', lion: 'أسد' },
      sv: { cat: 'Katt', dog: 'Hund', duck: 'Anka', elephant: 'Elefant', fish: 'Fisk', lion: 'Lejon' }
    }
  };

  var ICON_SVG =
    '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
    '<circle cx="32" cy="32" r="32" fill="#9ec1e8"/>' +
    '<circle cx="24" cy="23" r="7" fill="#ffffff"/>' +
    '<path d="M12 46c0-8 5-13 12-13s12 5 12 13z" fill="#ffffff"/>' +
    '<circle cx="42" cy="27" r="5.5" fill="#ffffff"/>' +
    '<path d="M33 48c0-6 4-11 9-11s9 5 9 11z" fill="#ffffff"/>' +
    '</svg>';

  var SPEAKER_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>' +
    '<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
    '</svg>';

  var lang = readLang();
  var langWarned = false;
  var icon = null;
  var dot = null;
  var gateEl = null;
  var areaEl = null;
  var a = 6;
  var b = 6;
  var pickerWasShown = false;
  var idleTimer = null;
  var listening = false;
  // Area state: which child form is open.
  // { id, mode: 'rename' | 'animal' | 'delete', noMatch }, or for a level
  // change { id, mode: 'level', state: 'loading' | 'fail' | 'list' |
  // 'confirm', levels, current, chosen }
  var editing = null;
  var adding = null;  // { animal }
  // Progress view: { childId, summary, items } once its data has loaded.
  var viewing = null;
  var loadToken = 0;    // a newer open, Back or close throws away a stale load
  var rulesPromise = null;
  // Sound of the progress view: one shared element, one Blob URL at a time.
  var audioEl = null;
  var currentUrl = null;
  var soundToken = 0;
  var backupFailed = false;  // the last save of a backup failed
  // Restore: { state: 'pending', text, day, names } | { state: 'bad' } |
  // { state: 'done' }, or null.
  var restoring = null;
  var MAX_FILE = 5 * 1024 * 1024;
  var readToken = 0;  // every forget throws away a file still being read
  var fileInput = null;
  var restoreBox = null;  // holds what a restore shows in the backup section

  function warn(msg, err) {
    console.warn('Arabyo parents: ' + msg, err === undefined ? '' : err);
  }

  function t(key) {
    var entry = TEXT[key];
    return entry ? entry[lang] : '';
  }

  // ---------- Language ----------

  function readLang() {
    try {
      var v = window.localStorage ? window.localStorage.getItem(LANG_KEY) : null;
      return v === 'sv' ? 'sv' : 'ar';
    } catch (err) {
      return 'ar';
    }
  }

  function switchLang() {
    lang = lang === 'ar' ? 'sv' : 'ar';
    try {
      window.localStorage.setItem(LANG_KEY, lang);
    } catch (err) {
      if (!langWarned) {
        langWarned = true;
        warn('could not save the language; it is kept until the app closes', err);
      }
    }
  }

  function setDir(node) {
    node.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    node.setAttribute('lang', lang);
  }

  // ---------- Small helpers ----------

  function progress() {
    var p = window.ArabyoProgress;
    return (p && typeof p === 'object') ? p : null;
  }

  function children() {
    var c = window.ArabyoChildren;
    return (c && typeof c === 'object') ? c : null;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(className, text, onClick) {
    var bt = el('button', className, text);
    bt.type = 'button';
    bt.addEventListener('click', onClick);
    return bt;
  }

  function nameSpan(name) {
    var s = el('span', 'pa-name', typeof name === 'string' ? name : '');
    s.setAttribute('dir', 'auto');
    return s;
  }

  function removeNode(node) {
    try {
      if (node && node.parentNode) node.parentNode.removeChild(node);
    } catch (err) {
      warn('could not remove a layer', err);
    }
  }

  function cleanName(value) {
    var name = typeof value === 'string' ? value.trim() : '';
    return (name.length >= 1 && name.length <= NAME_MAX) ? name : null;
  }

  function textInput(className) {
    var input = el('input', className);
    input.type = 'text';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('dir', 'auto');
    return input;
  }

  function photo(node, animal, index) {
    node.style.backgroundColor = PALETTE[index % PALETTE.length];
    if (typeof animal !== 'string' || !ANIMAL_RE.test(animal)) return;
    var img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.addEventListener('error', function () {
      warn('photo failed for ' + animal);
      removeNode(img);
    });
    img.src = new URL(PHOTO_DIR + animal + '.jpg', document.baseURI).href;
    node.appendChild(img);
  }

  // Calls fn inside try/catch; a thrown error is logged and gives undefined.
  function safe(label, fn) {
    try {
      return fn();
    } catch (err) {
      warn(label + ' failed', err);
      return undefined;
    }
  }

  // Every child action, open, close and the progress view forget a pending
  // restore; the language switch keeps it. Draws nothing.
  function forgetRestore() {
    restoring = null;
    readToken++;
    try { if (fileInput) fileInput.value = ''; } catch (err) { /* ignore */ }
    if (restoreBox) while (restoreBox.firstChild) restoreBox.removeChild(restoreBox.firstChild);
  }

  // ---------- Icon ----------

  function refresh() {
    try {
      if (!dot) return;
      var p = progress();
      var due = false;
      if (p && typeof p.backupDue === 'function') {
        due = safe('backupDue', function () { return p.backupDue(new Date()); }) === true;
      }
      dot.hidden = !due;
    } catch (err) {
      warn('could not update the icon', err);
    }
  }

  function onIcon() {
    if (gateEl || areaEl) return;
    var g = window.ArabyoWhereGame;
    try {
      if (g && typeof g.isBusy === 'function' && g.isBusy()) return;
    } catch (err) {
      warn('isBusy failed', err);
      return;
    }
    pickerWasShown = !!document.querySelector('.cp-root');
    if (g && typeof g.toStart === 'function') {
      safe('toStart', function () { return g.toStart(); });
    }
    openGate();
  }

  function makeIcon() {
    if (icon) return;
    icon = el('button', 'pa-icon');
    icon.type = 'button';
    icon.setAttribute('aria-label', 'parents');
    icon.innerHTML = ICON_SVG;
    dot = el('span', 'pa-dot');
    dot.hidden = true;
    icon.appendChild(dot);
    icon.addEventListener('click', onIcon);
    document.body.appendChild(icon);
  }

  // ---------- Idle timer ----------

  function onActivity() {
    if (!gateEl && !areaEl) return;
    restartIdle();
  }

  function restartIdle() {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = setTimeout(onIdle, IDLE_MS);
  }

  function startIdle() {
    if (!listening) {
      IDLE_EVENTS.forEach(function (name) {
        document.addEventListener(name, onActivity, { capture: true, passive: true });
      });
      listening = true;
    }
    restartIdle();
  }

  function stopIdle() {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = null;
    if (listening) {
      IDLE_EVENTS.forEach(function (name) {
        document.removeEventListener(name, onActivity, { capture: true, passive: true });
      });
      listening = false;
    }
  }

  function onIdle() {
    idleTimer = null;
    if (areaEl) closeArea();
    else if (gateEl) closeGate();
  }

  // ---------- Gate ----------

  function newQuestion() {
    var oldA = a;
    var oldB = b;
    do {
      a = 6 + Math.floor(Math.random() * 4);
      b = 6 + Math.floor(Math.random() * 4);
    } while (gateEl && a === oldA && b === oldB);
  }

  // Western, Arabic-Indic and Persian digits become 0-9; spaces around go.
  function normalise(value) {
    return String(value).replace(/[\u0660-\u0669]/g, function (c) {
      return String(c.charCodeAt(0) - 0x0660);
    }).replace(/[\u06f0-\u06f9]/g, function (c) {
      return String(c.charCodeAt(0) - 0x06f0);
    }).trim();
  }

  function questionText() {
    var nums = TEXT.numbers[lang];
    return t('question').replace('{a}', nums[a - 6]).replace('{b}', nums[b - 6]);
  }

  function renderGate() {
    while (gateEl.firstChild) gateEl.removeChild(gateEl.firstChild);
    setDir(gateEl);
    var bar = el('div', 'pa-bar');
    bar.appendChild(button('pa-btn pa-lang', t('otherLang'), function () {
      switchLang();
      renderGate();
    }));
    bar.appendChild(button('pa-btn pa-close', t('close'), closeGate));
    gateEl.appendChild(bar);

    var form = el('form', 'pa-gate-form');
    form.setAttribute('novalidate', '');
    var q = el('label', 'pa-question', questionText());
    var input = el('input', 'pa-input pa-answer');
    input.type = 'text';
    input.setAttribute('inputmode', 'numeric');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('dir', 'ltr');
    input.setAttribute('aria-label', t('answer'));
    input.id = 'pa-answer';
    q.setAttribute('for', 'pa-answer');
    var ok = el('button', 'pa-btn pa-primary', t('confirm'));
    ok.type = 'submit';
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      checkAnswer(input.value);
    });
    form.appendChild(q);
    form.appendChild(input);
    form.appendChild(ok);
    gateEl.appendChild(form);
  }

  function checkAnswer(value) {
    var v = normalise(value);
    if (/^[0-9]+$/.test(v) && parseInt(v, 10) === a * b) {
      openArea();
      return;
    }
    newQuestion();
    renderGate();
  }

  function openGate() {
    if (gateEl || areaEl) return;
    try {
      newQuestion();
      gateEl = el('div', 'pa-gate');
      renderGate();
      document.body.appendChild(gateEl);
      startIdle();
    } catch (err) {
      warn('could not open the gate', err);
      removeNode(gateEl);
      gateEl = null;
      stopIdle();
    }
  }

  function refreshAll() {
    var c = children();
    if (c && typeof c.refresh === 'function') safe('ArabyoChildren.refresh', function () { c.refresh(); });
    safe('refresh', refresh);
  }

  function closeGate() {
    if (!gateEl) return;
    removeNode(gateEl);
    gateEl = null;
    if (!areaEl) stopIdle();
    refreshAll();
  }

  // ---------- Area ----------

  function listChildren() {
    var p = progress();
    if (!p || typeof p.listChildren !== 'function') return null;
    var list = safe('listChildren', function () { return p.listChildren(); });
    return Array.isArray(list) ? list : null;
  }

  function activeId(list) {
    var p = progress();
    if (!p || typeof p.activeChildId !== 'function') return null;
    var id = safe('activeChildId', function () { return p.activeChildId(); });
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return id;
    }
    return null;
  }

  function unusedAnimals(list) {
    return ANIMALS.filter(function (animal) {
      return !list.some(function (c) { return c && c.animal === animal; });
    });
  }

  // Calls ArabyoProgress[name] with args; anything but true or a string id
  // (for addChild) is logged. Returns the result, or undefined if thrown.
  function call(name, args) {
    var p = progress();
    if (!p || typeof p[name] !== 'function') {
      warn('ArabyoProgress.' + name + ' missing');
      return undefined;
    }
    var res = safe(name, function () { return p[name].apply(p, args); });
    if (res === false || res === null) warn(name + ' returned ' + res);
    return res;
  }

  function renderArea() {
    if (!areaEl) return;
    while (areaEl.firstChild) areaEl.removeChild(areaEl.firstChild);
    setDir(areaEl);
    var bar = el('div', 'pa-bar');
    bar.appendChild(el('h1', 'pa-title', t('title')));
    bar.appendChild(button('pa-btn pa-lang', t('otherLang'), function () {
      switchLang();
      renderArea();
    }));
    bar.appendChild(button('pa-btn pa-close', t('close'), closeArea));
    areaEl.appendChild(bar);

    var body = el('div', 'pa-body');
    areaEl.appendChild(body);

    var list = progress() ? listChildren() : null;
    if (!list) {
      viewing = null;
      body.appendChild(el('p', 'pa-note', t('noChildren')));
      return;
    }
    if (viewing) {
      if (renderView(body, list)) return;
      viewing = null;
    }
    for (var i = 0; i < list.length; i++) {
      if (list[i] && typeof list[i].id === 'string' &&
          (typeof list[i].name !== 'string' || list[i].name.trim() === '')) {
        renderFirstName(body, list[i], i);
        return;
      }
    }
    renderChildren(body, list);
  }

  function renderFirstName(body, child, index) {
    var box = el('section', 'pa-first');
    var face = el('div', 'pa-face pa-face-big');
    photo(face, child.animal, index);
    box.appendChild(face);
    if (restoring && restoring.state === 'done') box.appendChild(el('p', 'pa-note', t('restored')));
    box.appendChild(nameForm(t('firstName'), '', function (name) {
      // Naming a child a restore brought keeps the restored line.
      var done = restoring && restoring.state === 'done' ? restoring : null;
      forgetRestore();
      restoring = done;
      call('renameChild', [child.id, name]);
      renderArea();
    }, null));
    body.appendChild(box);
  }

  // A name field with save (and cancel when onCancel is given). onSave gets
  // the trimmed name only when it has 1 to NAME_MAX characters.
  function nameForm(labelText, value, onSave, onCancel) {
    var form = el('form', 'pa-form');
    form.setAttribute('novalidate', '');
    var label = el('label', 'pa-label', labelText);
    var input = textInput('pa-input pa-name-input');
    input.value = value;
    input.id = 'pa-name-' + Math.floor(Math.random() * 1e9);
    label.setAttribute('for', input.id);
    var rule = el('p', 'pa-rule', t('nameRule'));
    rule.hidden = true;
    var row = el('div', 'pa-row');
    var ok = el('button', 'pa-btn pa-primary', t('save'));
    ok.type = 'submit';
    row.appendChild(ok);
    if (onCancel) row.appendChild(button('pa-btn', t('cancel'), onCancel));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = cleanName(input.value);
      if (name === null) {
        rule.hidden = false;
        return;
      }
      onSave(name);
    });
    form.appendChild(label);
    form.appendChild(input);
    form.appendChild(rule);
    form.appendChild(row);
    return form;
  }

  // Photo buttons for the given animals; onPick(animal) on tap.
  function animalChoice(animals, chosen, onPick) {
    var row = el('div', 'pa-animals');
    animals.forEach(function (animal) {
      var bt = button('pa-face pa-animal', undefined, function () { onPick(animal); });
      bt.setAttribute('aria-label', TEXT.animals[lang][animal] || animal);
      bt.setAttribute('aria-pressed', animal === chosen ? 'true' : 'false');
      if (animal === chosen) bt.className += ' pa-chosen';
      photo(bt, animal, ANIMALS.indexOf(animal));
      row.appendChild(bt);
    });
    return row;
  }

  function renderChildren(body, list) {
    reminderLine(body);
    var hs = window.ArabyoHomeScreen;
    if (hs && typeof hs.render === 'function') safe('ArabyoHomeScreen.render', function () { return hs.render(body, lang); });
    body.appendChild(el('h2', 'pa-heading', t('children')));
    var ul = el('ul', 'pa-list');
    list.forEach(function (child, index) {
      if (!child || typeof child.id !== 'string') return;
      ul.appendChild(childRow(child, index, list));
    });
    body.appendChild(ul);

    if (list.length >= MAX_CHILDREN) {
      adding = null;
      body.appendChild(el('p', 'pa-note', t('max')));
    } else if (!adding) {
      body.appendChild(button('pa-btn pa-primary pa-add', t('add'), function () {
        loadToken++;
        forgetRestore();
        adding = { animal: null };
        editing = null;
        renderArea();
      }));
    } else {
      body.appendChild(addForm(list));
    }
    backupSection(body);
    var off = window.ArabyoOffline;
    if (off && typeof off.render === 'function') safe('ArabyoOffline.render', function () { return off.render(body, lang); });
  }

  function childRow(child, index, list) {
    var li = el('li', 'pa-child');
    var head = el('div', 'pa-child-head');
    var face = el('div', 'pa-face');
    photo(face, child.animal, index);
    head.appendChild(face);
    head.appendChild(nameSpan(child.name));
    li.appendChild(head);

    var actions = el('div', 'pa-row');
    var p = progress();
    if (p && typeof p.childSummary === 'function') {
      actions.appendChild(button('pa-btn pa-progress', t('progressBtn'), function () {
        editing = null;
        adding = null;
        forgetRestore();
        openView(child.id);
      }));
    }
    [['rename', 'rename'], ['animal', 'animal'], ['delete', 'del']].forEach(function (pair) {
      actions.appendChild(button('pa-btn', t(pair[1]), function () {
        loadToken++;
        forgetRestore();
        editing = { id: child.id, mode: pair[0], noMatch: false };
        adding = null;
        renderArea();
      }));
    });
    if (p && typeof p.childSummary === 'function' && typeof p.setStartLevel === 'function') {
      actions.appendChild(button('pa-btn pa-level-btn', t('levelBtn'), function () {
        openLevels(child.id);
      }));
    }
    li.appendChild(actions);

    if (editing && editing.id === child.id) li.appendChild(editor(child, list));
    return li;
  }

  function closeEditor() {
    forgetRestore();
    editing = null;
    renderArea();
  }

  function editor(child, list) {
    var box = el('div', 'pa-editor');
    if (editing.mode === 'rename') {
      box.appendChild(nameForm(t('name'), child.name || '', function (name) {
        forgetRestore();
        call('renameChild', [child.id, name]);
        editing = null;
        renderArea();
      }, closeEditor));
    } else if (editing.mode === 'animal') {
      box.appendChild(el('p', 'pa-label', t('chooseAnimal')));
      box.appendChild(animalChoice(unusedAnimals(list), null, function (animal) {
        forgetRestore();
        call('setAnimal', [child.id, animal]);
        editing = null;
        renderArea();
      }));
      var row = el('div', 'pa-row');
      row.appendChild(button('pa-btn', t('cancel'), closeEditor));
      box.appendChild(row);
    } else if (editing.mode === 'delete') {
      box.appendChild(deleteForm(child));
    } else if (editing.mode === 'level') {
      levelEditor(box, child);
    }
    return box;
  }

  // ---------- Level change ----------

  function isLevelEditor(id) {
    return !!(editing && editing.id === id && editing.mode === 'level');
  }

  function openLevels(childId) {
    var token = ++loadToken;
    forgetRestore();
    editing = { id: childId, mode: 'level', state: 'loading', levels: null, current: null, chosen: null };
    adding = null;
    renderArea();
    var p = progress();
    Promise.all([getRules(), loadLevels()]).then(function (res) {
      if (token !== loadToken || !areaEl || !isLevelEditor(childId)) return;
      var data = res[1];
      var summary = null;
      try {
        if (!p || typeof p.childSummary !== 'function') throw new Error('childSummary missing');
        summary = p.childSummary(res[0], childId, data.idsByLevel, new Date());
      } catch (err) {
        warn('childSummary failed', err);
        summary = null;
      }
      var levels = Array.isArray(data.levelNumbers) ? data.levelNumbers.slice() : [];
      if (!data.levelsOk || levels.length === 0 || !summary || typeof summary !== 'object') {
        warn('the levels cannot be shown');
        editing.state = 'fail';
      } else {
        editing.state = 'list';
        editing.levels = levels;
        editing.current = summary.currentLevel;
      }
      renderArea();
    }).catch(function (err) {
      warn('level change failed', err);
      if (token !== loadToken || !areaEl || !isLevelEditor(childId)) return;
      editing.state = 'fail';
      renderArea();
    });
  }

  function cancelRow() {
    var row = el('div', 'pa-row');
    row.appendChild(button('pa-btn', t('cancel'), closeEditor));
    return row;
  }

  function levelEditor(box, child) {
    var state = editing.state;
    if (state === 'fail') {
      box.appendChild(el('p', 'pa-note', t('levelsFail')));
      box.appendChild(cancelRow());
    } else if (state === 'list') {
      box.appendChild(el('p', 'pa-label', t('chooseLevel')));
      var grid = el('div', 'pa-levels');
      editing.levels.forEach(function (n) {
        var bt = button('pa-btn pa-level', levelText(n), function () {
          if (!isLevelEditor(child.id) || editing.state !== 'list' || n === editing.current) return;
          forgetRestore();
          editing.chosen = n;
          editing.state = 'confirm';
          renderArea();
        });
        if (n === editing.current) {
          bt.setAttribute('aria-pressed', 'true');
          bt.className += ' pa-level-current';
          bt.disabled = true;
        } else {
          bt.setAttribute('aria-pressed', 'false');
        }
        grid.appendChild(bt);
      });
      box.appendChild(grid);
      box.appendChild(cancelRow());
    } else if (state === 'confirm') {
      var n = editing.chosen;
      var key = n > editing.current ? 'forward' : 'backward';
      var p = el('p', 'pa-label pa-level-confirm');
      var parts = t(key).split('{name}');
      p.appendChild(document.createTextNode(parts[0].replace('{n}', String(n))));
      p.appendChild(nameSpan(child.name));
      p.appendChild(document.createTextNode(parts.slice(1).join('').replace('{n}', String(n))));
      box.appendChild(p);
      var row = el('div', 'pa-row');
      var levels = editing.levels.slice();
      row.appendChild(button('pa-btn pa-primary', t('ok'), function () {
        if (!isLevelEditor(child.id) || editing.state !== 'confirm') return;
        forgetRestore();
        var res = call('setStartLevel', [child.id, n, levels]);
        if (res !== true && res !== false && res !== null && res !== undefined) {
          warn('setStartLevel returned ' + res);
        }
        editing = null;
        renderArea();
      }));
      row.appendChild(button('pa-btn', t('cancel'), closeEditor));
      box.appendChild(row);
    }
    // 'loading': nothing new is shown.
  }

  function deleteForm(child) {
    var form = el('form', 'pa-form');
    form.setAttribute('novalidate', '');
    var p = el('p', 'pa-label');
    var parts = t('deleteSentence').split('{name}');
    p.appendChild(document.createTextNode(parts[0]));
    p.appendChild(nameSpan(child.name));
    p.appendChild(document.createTextNode(parts.slice(1).join('')));
    var input = textInput('pa-input pa-delete-input');
    input.setAttribute('aria-label', t('name'));
    var note = el('p', 'pa-rule', t('noMatch'));
    note.hidden = !editing.noMatch;
    var row = el('div', 'pa-row');
    var del = el('button', 'pa-btn pa-danger', t('del'));
    del.type = 'submit';
    row.appendChild(del);
    row.appendChild(button('pa-btn', t('cancel'), closeEditor));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      forgetRestore();
      var res = call('deleteChild', [child.id, input.value]);
      if (res === true) {
        editing = null;
      } else {
        editing = { id: child.id, mode: 'delete', noMatch: true };
      }
      renderArea();
    });
    form.appendChild(p);
    form.appendChild(input);
    form.appendChild(note);
    form.appendChild(row);
    return form;
  }

  function addForm(list) {
    var box = el('section', 'pa-editor pa-adding');
    var form = nameForm(t('name'), '', function (name) {
      forgetRestore();
      if (!adding || !adding.animal) {
        animalRule.hidden = false;
        return;
      }
      var current = listChildren() || list;
      // activeChildId() names a single child even when none is saved as
      // active, so the only child is always made active before adding; this
      // never changes which child is active.
      if (current.length === 1) {
        call('setActiveChild', [current[0].id]);
      }
      call('addChild', [name, adding.animal, new Date()]);
      adding = null;
      renderArea();
    }, function () {
      forgetRestore();
      adding = null;
      renderArea();
    });
    var nameInput = form.querySelector('input');
    var animalRule = el('p', 'pa-rule', t('animalRule'));
    animalRule.hidden = true;
    var choice = el('div', 'pa-choice');
    choice.appendChild(el('p', 'pa-label', t('chooseAnimal')));
    function drawAnimals() {
      while (choice.childNodes.length > 1) choice.removeChild(choice.lastChild);
      choice.appendChild(animalChoice(unusedAnimals(list), adding && adding.animal, function (animal) {
        forgetRestore();
        if (adding) adding.animal = animal;
        animalRule.hidden = true;
        drawAnimals();
      }));
      choice.appendChild(animalRule);
    }
    drawAnimals();
    // The animal choice sits between the name field and the save button.
    form.insertBefore(choice, form.querySelector('.pa-row'));
    box.appendChild(form);
    if (nameInput) nameInput.setAttribute('aria-label', t('name'));
    return box;
  }

  // ---------- Backup ----------

  // The local calendar day of d as 'YYYY-MM-DD'.
  function dayKey(d) {
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  // Runs inside the tap: downloads the backup file, then notes the day.
  function saveBackup() {
    var now;
    var url = null;
    var link = null;
    try {
      now = new Date();
      var text = ArabyoProgress.exportBackup(now);
      if (typeof text !== 'string') throw new Error('exportBackup gave no text');
      url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      link = document.createElement('a');
      link.href = url;
      link.download = 'arabyo-backup-' + dayKey(now) + '.json';
      document.body.appendChild(link);
      link.click();
      removeNode(link);
    } catch (err) {
      // Clean up at once, show the failure text, and do not note the day.
      try { removeNode(link); } catch (e) { /* ignore */ }
      try { if (url !== null) URL.revokeObjectURL(url); } catch (e) { warn('revoke failed', e); }
      try { warn('backup save failed', err); } catch (e) { /* ignore */ }
      try { backupFailed = true; renderArea(); } catch (e) { /* ignore */ }
      return;
    }
    setTimeout(function () {
      try { URL.revokeObjectURL(url); } catch (err) { warn('revoke failed', err); }
    }, 30000);
    backupFailed = false;
    call('setLastBackupDay', [now]);
    refresh();
    renderArea();
  }

  // Whole calendar days from day to the local day of now, counted at local
  // noon so a daylight-saving change cannot move the count; null if no day.
  function daysSince(day, now) {
    var m = typeof day === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
    if (!m) return null;
    var from = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), 12);
    var to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
    var n = Math.round((to - from) / 86400000);
    return isFinite(n) ? n : null;
  }

  // The reminder line above the children list, only when a backup is due.
  function reminderLine(body) {
    var p = progress();
    if (!p || typeof p.backupDue !== 'function' || typeof p.exportBackup !== 'function') return;
    var now = new Date();
    if (safe('backupDue', function () { return p.backupDue(now); }) !== true) return;
    var last;
    try {
      last = JSON.parse(p.exportBackup(now)).progress.lastBackupDay;
    } catch (err) {
      warn('could not read the last backup day', err);
      return;
    }
    var text;
    if (last === null) {
      text = t('backupNever');
    } else {
      var d = daysSince(last, now);
      if (d === null) {
        warn('last backup day is not usable', last);
        return;
      }
      text = t('backupDays').replace('{d}', String(d));
    }
    var box = el('div', 'pa-section pa-reminder');
    box.appendChild(el('p', 'pa-note', text));
    var row = el('div', 'pa-row');
    row.appendChild(button('pa-btn pa-primary', t('backupSave'), saveBackup));
    box.appendChild(row);
    body.appendChild(box);
  }

  function backupSection(body) {
    var box = section(body, 'backupHeading');
    box.className += ' pa-backup';
    var row = el('div', 'pa-row');
    row.appendChild(button('pa-btn pa-primary', t('backupSave'), saveBackup));
    var input = el('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.hidden = true;
    fileInput = input;
    input.addEventListener('change', function () { chooseFile(input); });
    row.appendChild(button('pa-btn', t('restoreBtn'), function () { input.click(); }));
    box.appendChild(row);
    box.appendChild(input);
    if (backupFailed) box.appendChild(el('p', 'pa-note', t('backupFail')));
    restoreBox = el('div');
    box.appendChild(restoreBox);
    var r = restoring;
    if (!r) return;
    if (r.state === 'bad') restoreBox.appendChild(el('p', 'pa-note', t('notBackup')));
    if (r.state === 'done') restoreBox.appendChild(el('p', 'pa-note', t('restored')));
    if (r.state !== 'pending') return;
    restoreBox.appendChild(el('p', 'pa-label', t('backupDate')));
    restoreBox.appendChild(el('p', null, dateText(r.day)));
    restoreBox.appendChild(el('p', 'pa-label', t('inFile')));
    r.names.forEach(function (name) {
      var line = el('p');
      line.appendChild(nameSpan((typeof name === 'string' && name.trim()) || t('noName')));
      restoreBox.appendChild(line);
    });
    restoreBox.appendChild(el('p', 'pa-label', t('replace')));
    var ask = el('div', 'pa-row');
    ask.appendChild(button('pa-btn pa-primary', t('ok'), function () { confirmRestore(r); }));
    ask.appendChild(button('pa-btn', t('cancel'), function () {
      forgetRestore();
      renderArea();
    }));
    restoreBox.appendChild(ask);
  }

  // A read result counts only while its token is current, the area is open
  // and no progress view is shown.
  function readLive(token) {
    return token === readToken && !!areaEl && !viewing;
  }

  function badFile(token) {
    if (!readLive(token)) return;
    restoring = { state: 'bad' };
    renderArea();
  }

  // Reads the chosen file as text on the device. It has its own readToken,
  // so a file choice never ends a level editor that is loading.
  function chooseFile(input) {
    var f = null;
    try { f = input.files && input.files[0]; } catch (err) { f = null; }
    restoring = null;
    readToken++;
    input.value = '';
    if (!f) return;
    var token = readToken;
    try {
      if (!(f.size <= MAX_FILE)) {
        badFile(token);
        return;
      }
      var reader = new FileReader();
      reader.onload = function () { gotText(token, reader.result); };
      reader.onerror = function () {
        warn('the file could not be read', reader.error);
        badFile(token);
      };
      reader.readAsText(f);
    } catch (err) {
      warn('the file could not be read', err);
      badFile(token);
    }
  }

  function gotText(token, text) {
    if (!readLive(token)) return;
    var p = progress();
    var b = p && typeof p.readBackup === 'function' ?
      safe('readBackup', function () { return p.readBackup(text); }) : null;
    if (!b || typeof b !== 'object' || !Array.isArray(b.children) || typeof text !== 'string') {
      badFile(token);
      return;
    }
    restoring = { state: 'pending', text: text, day: b.createdDay, names: b.children };
    renderArea();
  }

  function confirmRestore(r) {
    if (!r || restoring !== r || r.state !== 'pending' || !areaEl || viewing) return;
    loadToken++;          // a view or level load still in flight is thrown away
    stopSound();
    viewing = editing = adding = null;
    var res = call('restoreBackup', [r.text]);
    forgetRestore();
    if (res === true) {
      restoring = { state: 'done' };
      editing = adding = null;
      refresh();
    } else {
      restoring = { state: 'bad' };
    }
    renderArea();
  }

  // ---------- Progress view: data (read only) ----------

  function getJson(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
      return res.json();
    });
  }

  // Resolves to the rules, or null if they cannot be loaded. Loaded once.
  function getRules() {
    if (!rulesPromise) {
      var p = progress();
      rulesPromise = new Promise(function (resolve) {
        try {
          if (!p || typeof p.loadRules !== 'function') throw new Error('loadRules missing');
          Promise.resolve(p.loadRules()).then(resolve, function (err) {
            warn('rules could not be loaded', err);
            resolve(null);
          });
        } catch (err) {
          warn('rules could not be loaded', err);
          resolve(null);
        }
      });
    }
    return rulesPromise;
  }

  // Resolves to { idsByLevel, items, levelNumbers, levelsOk }: levelNumbers
  // are the integer levels of 0 or more listed in levels.json, in file order;
  // levelsOk is false when levels.json failed or has no levels list.
  // idsByLevel maps each level number to
  // its item ids in teaching order; items maps an id to { image, audio }, the
  // URLs resolved against the level file, as js/where-game.js does. Never
  // rejects: a level file that fails is left out, with console.warn.
  function loadLevels() {
    var idsByLevel = {};
    var items = {};
    var levelNumbers = [];
    var levelsOk = false;
    var contentBase;
    try {
      contentBase = new URL('content/', document.baseURI).href;
    } catch (err) {
      warn('content folder unknown', err);
      return Promise.resolve({ idsByLevel: idsByLevel, items: items, levelNumbers: levelNumbers, levelsOk: false });
    }
    return getJson(new URL('levels.json', contentBase).href)
      .then(function (data) {
        levelsOk = !!(data && Array.isArray(data.levels));
        var levels = levelsOk ? data.levels : [];
        levels.forEach(function (entry) {
          var n = entry && entry.level;
          if (typeof n === 'number' && Math.floor(n) === n && n >= 0) levelNumbers.push(n);
        });
        return Promise.all(levels.map(function (entry) {
          return loadLevel(entry, contentBase).then(function (res) {
            if (res) idsByLevel[res.level] = res.ids;
          });
        }));
      }, function (err) {
        warn('levels.json could not be loaded', err);
      })
      .then(function () {
        return { idsByLevel: idsByLevel, items: items, levelNumbers: levelNumbers, levelsOk: levelsOk };
      });

    function loadLevel(entry, base) {
      var level = entry && entry.level;
      if (typeof level !== 'number' || Math.floor(level) !== level || level < 0 ||
          typeof entry.folder !== 'string' || !entry.folder ||
          typeof entry.file !== 'string' || !entry.file) {
        warn('a levels.json entry is not usable', entry);
        return Promise.resolve(null);
      }
      var levelHref;
      try {
        levelHref = new URL(entry.file, new URL(entry.folder + '/', base).href).href;
      } catch (err) {
        warn('level ' + level + ' file unknown', err);
        return Promise.resolve(null);
      }
      return getJson(levelHref).then(function (file) {
        var raw = (file && Array.isArray(file.items)) ? file.items : [];
        var ids = [];
        raw.forEach(function (item) {
          if (!item || typeof item.id !== 'string' || !item.id) return;
          ids.push(item.id);
          if (Object.prototype.hasOwnProperty.call(items, item.id)) return;
          var info = { image: null, audio: null };
          try {
            if (typeof item.image === 'string' && item.image) {
              info.image = new URL(item.image, levelHref).href;
            }
            if (typeof item.audioAr === 'string' && item.audioAr) {
              info.audio = new URL(item.audioAr, levelHref).href;
            }
          } catch (err) {
            warn('a file path of ' + item.id + ' is not usable', err);
          }
          items[item.id] = info;
        });
        return { level: level, ids: ids };
      }, function (err) {
        warn('level ' + level + ' file could not be loaded; left out', err);
        return null;
      });
    }
  }

  function openView(childId) {
    forgetRestore();
    stopSound();
    var token = ++loadToken;
    var p = progress();
    Promise.all([getRules(), loadLevels()]).then(function (res) {
      if (token !== loadToken || !areaEl) return;
      var summary = null;
      try {
        if (!p || typeof p.childSummary !== 'function') throw new Error('childSummary missing');
        summary = p.childSummary(res[0], childId, res[1].idsByLevel, new Date());
      } catch (err) {
        warn('childSummary failed', err);
        summary = null;
      }
      if (!summary || typeof summary !== 'object') {
        if (summary === null) warn('no summary for this child');
        viewing = null;
        renderArea();
        return;
      }
      viewing = { childId: childId, summary: summary, items: res[1].items };
      renderArea();
    }).catch(function (err) {
      warn('progress view failed', err);
      if (token !== loadToken || !areaEl) return;
      viewing = null;
      renderArea();
    });
  }

  function closeView() {
    loadToken++;
    forgetRestore();
    stopSound();
    viewing = null;
    renderArea();
  }

  // ---------- Progress view: sound ----------

  function getAudio() {
    if (!audioEl) {
      audioEl = new Audio();
      audioEl.preload = 'auto';
    }
    return audioEl;
  }

  function revokeCurrent() {
    if (!currentUrl) return;
    try { URL.revokeObjectURL(currentUrl); } catch (err) { warn('revoke failed', err); }
    currentUrl = null;
  }

  function stopSound() {
    soundToken++;
    try {
      if (audioEl) audioEl.pause();
    } catch (err) {
      warn('pause failed', err);
    }
    revokeCurrent();
  }

  // A tiny silent WAV, the same as in js/where-game.js. Played inside the tap
  // so iPad Safari lets this element play the word after the fetch.
  function silentWavBlob() {
    var samples = 800; // 0.1 s at 8 kHz, 8-bit mono
    var buf = new ArrayBuffer(44 + samples);
    var v = new DataView(buf);
    function str(off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); v.setUint32(4, 36 + samples, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    str(36, 'data'); v.setUint32(40, samples, true);
    for (var i = 0; i < samples; i++) v.setUint8(44 + i, 128);
    return new Blob([buf], { type: 'audio/wav' });
  }

  function startPlay(a, label) {
    var pr = a.play();
    if (pr && typeof pr.catch === 'function') {
      pr.catch(function (err) { warn(label, err); });
    }
  }

  function playWord(url) {
    stopSound();
    var token = soundToken;
    try {
      var a = getAudio();
      currentUrl = URL.createObjectURL(silentWavBlob());
      a.src = currentUrl;
      startPlay(a, 'audio unlock failed');
    } catch (err) {
      warn('audio unlock failed', err);
    }
    try {
      fetch(url)
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.blob();
        })
        .then(function (blob) {
          if (token !== soundToken) return;
          var a = getAudio();
          var u = URL.createObjectURL(blob);
          revokeCurrent();
          currentUrl = u;
          a.src = u;
          var pr = a.play();
          if (pr && typeof pr.catch === 'function') {
            pr.catch(function (err) {
              if (token === soundToken) warn('could not play ' + url, err);
            });
          }
        })
        .catch(function (err) {
          if (token === soundToken) warn('could not play ' + url, err);
        });
    } catch (err) {
      warn('could not play ' + url, err);
    }
  }

  // ---------- Progress view: drawing ----------

  function levelText(n) {
    return t('levelN').replace('{n}', String(n));
  }

  // 'YYYY-MM-DD' as day, month name and year, read from the text itself so
  // no time zone can move it.
  function dateText(day) {
    var m = typeof day === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
    var month = m ? parseInt(m[2], 10) : 0;
    if (!m || month < 1 || month > 12) return String(day);
    return parseInt(m[3], 10) + ' ' + TEXT.months[lang][month - 1] + ' ' + m[1];
  }

  function numbers(list) {
    return Array.isArray(list) ? list.filter(function (n) {
      return typeof n === 'number' && isFinite(n);
    }) : [];
  }

  function section(body, headingKey) {
    var box = el('section', 'pa-section');
    box.appendChild(el('h2', 'pa-heading', t(headingKey)));
    body.appendChild(box);
    return box;
  }

  function wordTile(id, index, items) {
    var info = (typeof id === 'string' && Object.prototype.hasOwnProperty.call(items, id)) ? items[id] : null;
    var tile = el('div', 'pa-word');
    var circle = el('div', 'pa-placeholder');
    circle.style.backgroundColor = PALETTE[index % PALETTE.length];
    if (info && info.image) {
      var img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      img.addEventListener('error', function () {
        warn('photo failed for ' + id);
        removeNode(img);
      });
      img.src = info.image;
      circle.appendChild(img);
    }
    tile.appendChild(circle);
    if (info && info.audio) {
      var bt = button('pa-play', undefined, function () { playWord(info.audio); });
      bt.setAttribute('aria-label', t('listen'));
      bt.innerHTML = SPEAKER_SVG;
      tile.appendChild(bt);
    }
    return tile;
  }

  function wordList(body, headingKey, ids, items) {
    var box = section(body, headingKey);
    var list = Array.isArray(ids) ? ids : [];
    if (list.length === 0) {
      box.appendChild(el('p', 'pa-note', t('noWords')));
      return;
    }
    var grid = el('div', 'pa-words');
    list.forEach(function (id, i) { grid.appendChild(wordTile(id, i, items)); });
    box.appendChild(grid);
  }

  // Draws the open progress view; false if its child is no longer there.
  function renderView(body, list) {
    var child = null;
    var index = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === viewing.childId) { child = list[i]; index = i; break; }
    }
    if (!child) return false;
    var s = viewing.summary;
    var items = viewing.items || {};

    var view = el('section', 'pa-progress-view');
    body.appendChild(view);
    var top = el('div', 'pa-row');
    top.appendChild(button('pa-btn pa-back', t('back'), closeView));
    view.appendChild(top);

    var head = el('div', 'pa-child-head');
    var face = el('div', 'pa-face');
    photo(face, child.animal, index);
    head.appendChild(face);
    head.appendChild(nameSpan(child.name));
    view.appendChild(head);

    section(view, 'currentLevel').appendChild(el('p', 'pa-level-line', levelText(s.currentLevel)));

    var fin = section(view, 'finished');
    var finished = numbers(s.levelsFinished);
    if (finished.length === 0) fin.appendChild(el('p', 'pa-note', t('noneYet')));
    finished.forEach(function (n) { fin.appendChild(el('p', 'pa-level-line', levelText(n))); });
    numbers(s.skippedLevels).forEach(function (n) {
      if (finished.indexOf(n) !== -1) return;
      var line = el('p', 'pa-level-line', levelText(n) + ' ');
      line.appendChild(el('span', 'pa-skipped', t('skipped')));
      fin.appendChild(line);
    });

    var help = Array.isArray(s.needsHelp) ? s.needsHelp : [];
    var learning = (Array.isArray(s.stillLearning) ? s.stillLearning : []).filter(function (id) {
      return help.indexOf(id) === -1;
    });
    wordList(view, 'learned', s.learned, items);
    wordList(view, 'learning', learning, items);
    wordList(view, 'help', help, items);

    section(view, 'lastPlayed').appendChild(el('p', 'pa-level-line',
      s.lastPlayedDay === null || s.lastPlayedDay === undefined ? t('notPlayed') : dateText(s.lastPlayedDay)));
    section(view, 'week').appendChild(el('p', 'pa-level-line', String(s.daysThisWeek)));
    section(view, 'stars').appendChild(el('p', 'pa-level-line', String(s.stars)));
    return true;
  }

  function openArea() {
    try {
      removeNode(gateEl);
      gateEl = null;
      editing = null;
      adding = null;
      viewing = null;
      backupFailed = false;
      forgetRestore();
      loadToken++;
      stopSound();
      areaEl = el('div', 'pa-root');
      document.body.appendChild(areaEl);
      renderArea();
      startIdle();
    } catch (err) {
      warn('could not open the area', err);
    }
  }

  function closeArea() {
    if (!areaEl) return;
    removeNode(areaEl);
    areaEl = null;
    editing = null;
    adding = null;
    viewing = null;
    backupFailed = false;
    forgetRestore();
    loadToken++;
    stopSound();
    stopIdle();
    var off = window.ArabyoOffline;
    if (off && typeof off.close === 'function') safe('ArabyoOffline.close', function () { return off.close(); });
    var c = children();
    var list = progress() ? listChildren() : null;
    if (list && c) {
      var n = list.length;
      if (n >= 2 && (activeId(list) === null || pickerWasShown)) {
        if (typeof c.showPicker === 'function') safe('showPicker', function () { c.showPicker(); });
      } else if (n === 1) {
        // Always set: activeChildId() names a single child even when none is
        // saved as active.
        call('setActiveChild', [list[0].id]);
        if (typeof c.hidePicker === 'function') safe('hidePicker', function () { c.hidePicker(); });
      } else if (n === 0) {
        if (typeof c.hidePicker === 'function') safe('hidePicker', function () { c.hidePicker(); });
      }
    }
    pickerWasShown = false;
    refreshAll();
  }

  // ---------- Public ----------

  function open() {
    onIcon();
  }

  function close() {
    if (areaEl) closeArea();
    else if (gateEl) closeGate();
  }

  function init() {
    try {
      makeIcon();
      refresh();
    } catch (err) {
      warn('init failed', err);
    }
  }

  window.ArabyoParents = { open: open, close: close, refresh: refresh };

  try {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  } catch (err) {
    warn('init failed', err);
  }
})();
