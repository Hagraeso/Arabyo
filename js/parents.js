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
// animal, delete). A child with an empty name is first asked for a name.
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
  var editing = null; // { id, mode: 'rename' | 'animal' | 'delete', noMatch }
  var adding = null;  // { animal }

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
      body.appendChild(el('p', 'pa-note', t('noChildren')));
      return;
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
    box.appendChild(nameForm(t('firstName'), '', function (name) {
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
      return;
    }
    if (!adding) {
      body.appendChild(button('pa-btn pa-primary pa-add', t('add'), function () {
        adding = { animal: null };
        editing = null;
        renderArea();
      }));
      return;
    }
    body.appendChild(addForm(list));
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
    [['rename', 'rename'], ['animal', 'animal'], ['delete', 'del']].forEach(function (pair) {
      actions.appendChild(button('pa-btn', t(pair[1]), function () {
        editing = { id: child.id, mode: pair[0], noMatch: false };
        adding = null;
        renderArea();
      }));
    });
    li.appendChild(actions);

    if (editing && editing.id === child.id) li.appendChild(editor(child, list));
    return li;
  }

  function closeEditor() {
    editing = null;
    renderArea();
  }

  function editor(child, list) {
    var box = el('div', 'pa-editor');
    if (editing.mode === 'rename') {
      box.appendChild(nameForm(t('name'), child.name || '', function (name) {
        call('renameChild', [child.id, name]);
        editing = null;
        renderArea();
      }, closeEditor));
    } else if (editing.mode === 'animal') {
      box.appendChild(el('p', 'pa-label', t('chooseAnimal')));
      box.appendChild(animalChoice(unusedAnimals(list), null, function (animal) {
        call('setAnimal', [child.id, animal]);
        editing = null;
        renderArea();
      }));
      var row = el('div', 'pa-row');
      row.appendChild(button('pa-btn', t('cancel'), closeEditor));
      box.appendChild(row);
    } else if (editing.mode === 'delete') {
      box.appendChild(deleteForm(child));
    }
    return box;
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

  function openArea() {
    try {
      removeNode(gateEl);
      gateEl = null;
      editing = null;
      adding = null;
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
    stopIdle();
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
