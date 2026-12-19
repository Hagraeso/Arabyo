// Arabyo: the travel section of the parents' area ("download everything").
//
// js/parents.js calls window.ArabyoOffline.render(parent, lang) right below
// the backup section, and window.ArabyoOffline.close() when the area closes.
// render appends one section, class 'pa-section pa-offline', and draws it
// from this file's own state: the status of the level downloads, the size
// still missing, a running download with a <progress> bar, and a delete
// button with a confirmation. close() forgets the confirmation, the lines and
// the check results; a running download keeps going and its bar shows again
// when the area reopens.
//
// This file makes no request itself: it only calls window.ArabyoContent
// (status, missingSize, downloadAll, deleteAll in js/app.js). If that is
// missing, render appends nothing. Texts are in TEXT below, in Arabic (Modern
// Standard Arabic without tashkeel: these screens are for adults) and
// Swedish; lang 'sv' gives Swedish, any other value Arabic. Only existing
// classes are used, so no CSS is needed. Nothing leaves the device. Any
// failure is logged with console.warn only.

(function () {
  'use strict';

  var TEXT = {
    heading: { ar: 'التحميل للسفر', sv: 'Ladda ner för resan' },
    button: { ar: 'حمل كل شيء', sv: 'Ladda ner allt' },
    size: {
      ar: 'الحجم حوالي {x} ميغابايت. يفضل الاتصال بشبكة Wi-Fi.',
      sv: 'Ungefär {x} MB. Wi-Fi rekommenderas.'
    },
    unknown: { ar: 'الحجم غير معروف', sv: 'Okänd storlek' },
    progress: { ar: '{done} من {total}', sv: '{done} av {total}' },
    failure: {
      ar: 'تعذر التحميل. تأكد من الاتصال بالإنترنت وحاول مرة أخرى.',
      sv: 'Nedladdningen misslyckades. Kontrollera internetanslutningen och försök igen.'
    },
    ready: { ar: 'جاهز بدون إنترنت، {day}', sv: 'Redo utan internet, {day}' },
    newContent: { ar: 'يوجد محتوى جديد، حمله', sv: 'Nytt innehåll finns, ladda ner det' },
    del: { ar: 'احذف الملفات المحملة', sv: 'Radera nedladdade filer' },
    confirm: {
      ar: 'سيتم حذف الملفات المحملة. لن يعمل اللعب بدون إنترنت حتى تحملها مرة أخرى. لن يحذف التقدم. هل توافق؟',
      sv: 'De nedladdade filerna raderas. Spelen fungerar inte utan internet förrän de laddas ner igen. Framstegen raderas inte. Vill du fortsätta?'
    },
    afterDelete: { ar: 'تم حذف الملفات المحملة.', sv: 'De nedladdade filerna har raderats.' },
    ok: { ar: 'موافق', sv: 'Fortsätt' },
    cancel: { ar: 'إلغاء', sv: 'Avbryt' },
    months: {
      ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
        'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
      sv: ['januari', 'februari', 'mars', 'april', 'maj', 'juni',
        'juli', 'augusti', 'september', 'oktober', 'november', 'december']
    }
  };

  // check: 'none' (not asked since the last close), 'pending' or 'done'.
  var check = 'none';
  var statusRes = null;
  var sizeRes = null; // null (not asked), 'pending' or the missingSize() result
  var checkToken = 0;
  var closeGen = 0;
  var deleteSeq = 0;
  var running = false;
  var done = 0;
  var total = 0;
  var confirming = false;
  var deleting = false;
  var lines = { failure: false, afterDelete: false };
  var sectionEl = null;
  var lastLang = 'ar';

  function warn(message, err) {
    try {
      if (err === undefined) console.warn('Arabyo offline: ' + message);
      else console.warn('Arabyo offline: ' + message, err);
    } catch (e) { /* ignore */ }
  }

  function api() {
    var c = window.ArabyoContent;
    return c && typeof c === 'object' ? c : null;
  }

  function t(key) {
    return TEXT[key][lastLang];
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
    bt.addEventListener('click', function () {
      try {
        onClick();
      } catch (err) {
        warn('button failed', err);
      }
    });
    return bt;
  }

  // 'YYYY-MM-DD' as day, month name and year, as dateText in js/parents.js.
  function dateText(day) {
    var m = typeof day === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
    var month = m ? parseInt(m[2], 10) : 0;
    if (!m || month < 1 || month > 12) return String(day);
    return parseInt(m[3], 10) + ' ' + TEXT.months[lastLang][month - 1] + ' ' + m[1];
  }

  // Megabytes with one decimal and a decimal point; 0.1 when some bytes
  // would round to 0.0.
  function sizeText(bytes) {
    var b = typeof bytes === 'number' && isFinite(bytes) ? bytes : 0;
    if (b <= 0) return '0.0';
    return Math.max(0.1, Math.round(b / 100000) / 10).toFixed(1);
  }

  function levels() {
    return statusRes && Array.isArray(statusRes.levels) ? statusRes.levels : [];
  }

  function anyStored() {
    return levels().some(function (L) { return L && L.hasStored === true; });
  }

  function anyNewContent() {
    return levels().some(function (L) { return L && L.hasStored === true && L.complete !== true; });
  }

  function isShown() {
    try {
      return !!(sectionEl && sectionEl.isConnected);
    } catch (err) {
      return false;
    }
  }

  // ---------- Check ----------

  function startCheck() {
    var c = api();
    var token = ++checkToken;
    check = 'pending';
    statusRes = null;
    sizeRes = null;
    redraw();
    if (!c || typeof c.status !== 'function') {
      check = 'done';
      statusRes = {};
      redraw();
      return;
    }
    var p;
    try {
      p = Promise.resolve(c.status());
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(function (res) {
      if (token !== checkToken) return;
      statusRes = res && typeof res === 'object' ? res : {};
      check = 'done';
      if (statusRes.allComplete !== true) startSize(token);
      redraw();
    }, function (err) {
      if (token !== checkToken) return;
      warn('status failed', err);
      statusRes = {};
      check = 'done';
      redraw();
    });
  }

  function startSize(token) {
    var c = api();
    sizeRes = 'pending';
    var p;
    try {
      if (!c || typeof c.missingSize !== 'function') throw new Error('no missingSize');
      p = Promise.resolve(c.missingSize());
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(function (res) {
      if (token !== checkToken) return;
      sizeRes = res && typeof res === 'object' ? res : { files: 0, bytes: 0, known: false };
      redraw();
    }, function (err) {
      if (token !== checkToken) return;
      warn('missingSize failed', err);
      sizeRes = { files: 0, bytes: 0, known: false };
      redraw();
    });
  }

  // ---------- Download and delete ----------

  function onDownload() {
    if (running || deleting) return;
    var c = api();
    if (!c || typeof c.downloadAll !== 'function') return;
    running = true;
    done = 0;
    total = sizeRes && typeof sizeRes === 'object' && typeof sizeRes.files === 'number' ? sizeRes.files : 0;
    lines.failure = false;
    lines.afterDelete = false;
    var gen = closeGen;
    var seq = deleteSeq;
    redraw();
    var p;
    try {
      p = Promise.resolve(c.downloadAll(function (d, n) {
        try {
          if (typeof d === 'number' && isFinite(d)) done = d;
          if (typeof n === 'number' && isFinite(n)) total = n;
          redraw();
        } catch (err) {
          warn('progress failed', err);
        }
      }));
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(function (res) {
      finishDownload(gen, seq, !!(res && res.complete === true), null);
    }, function (err) {
      finishDownload(gen, seq, false, err);
    });
  }

  function finishDownload(gen, seq, complete, err) {
    running = false;
    if (err) warn('download failed', err);
    // A delete started meanwhile: the delete checks again by itself.
    if (deleteSeq !== seq) {
      redraw();
      return;
    }
    // The area closed meanwhile: only the running state is cleared; a
    // reopened area checks again.
    if (gen !== closeGen) {
      if (isShown()) startCheck();
      return;
    }
    if (!complete) lines.failure = true;
    startCheck();
  }

  function onDelete() {
    if (running || deleting) return;
    confirming = true;
    redraw();
  }

  function onCancel() {
    confirming = false;
    redraw();
  }

  function onOk() {
    if (deleting) return;
    var c = api();
    confirming = false;
    if (!c || typeof c.deleteAll !== 'function') {
      redraw();
      return;
    }
    deleting = true;
    deleteSeq++;
    lines.failure = false;
    lines.afterDelete = false;
    var gen = closeGen;
    redraw();
    var p;
    try {
      p = Promise.resolve(c.deleteAll());
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(function (r) {
      finishDelete(gen, r === true, null);
    }, function (err) {
      finishDelete(gen, false, err);
    });
  }

  function finishDelete(gen, ok, err) {
    deleting = false;
    if (gen !== closeGen) {
      if (isShown()) startCheck();
      return;
    }
    if (ok) lines.afterDelete = true;
    else warn('delete failed', err === null ? undefined : err);
    startCheck();
  }

  // ---------- Drawing ----------

  // Redraws the last drawn section in place, only while it is in the
  // document; otherwise the state waits for the next render.
  function redraw() {
    try {
      if (isShown()) drawFresh();
    } catch (err) {
      warn('redraw failed', err);
    }
  }

  // Clears everything after the heading and draws again.
  function drawFresh() {
    var heading = sectionEl.firstChild;
    while (heading && heading.nextSibling) sectionEl.removeChild(heading.nextSibling);
    draw();
  }

  function draw() {
    var box = sectionEl;
    if (running) {
      var bar = el('progress');
      bar.max = total;
      bar.value = done;
      box.appendChild(bar);
      box.appendChild(el('p', 'pa-note', t('progress')
        .replace('{done}', String(done)).replace('{total}', String(total))));
      return;
    }
    if (confirming) {
      box.appendChild(el('p', 'pa-label', t('confirm')));
      var row = el('div', 'pa-row');
      row.appendChild(button('pa-btn pa-primary', t('ok'), onOk));
      row.appendChild(button('pa-btn', t('cancel'), onCancel));
      box.appendChild(row);
      return;
    }
    if (deleting || check !== 'done') return;

    var s = statusRes || {};
    if (s.allComplete === true && s.readyDay) {
      box.appendChild(el('p', 'pa-note', t('ready').replace('{day}', dateText(s.readyDay))));
      var readyRow = el('div', 'pa-row');
      readyRow.appendChild(button('pa-btn', t('del'), onDelete));
      box.appendChild(readyRow);
      return;
    }

    if (lines.failure || s.ok === false) box.appendChild(el('p', 'pa-note', t('failure')));
    if (lines.afterDelete) box.appendChild(el('p', 'pa-note', t('afterDelete')));
    if (anyNewContent()) box.appendChild(el('p', 'pa-note', t('newContent')));
    if (sizeRes && typeof sizeRes === 'object') {
      if (sizeRes.known === true && typeof sizeRes.files === 'number' && sizeRes.files > 0) {
        box.appendChild(el('p', 'pa-note', t('size').replace('{x}', sizeText(sizeRes.bytes))));
      } else if (sizeRes.known === false) {
        box.appendChild(el('p', 'pa-note', t('unknown')));
      }
    }
    var btns = el('div', 'pa-row');
    btns.appendChild(button('pa-btn pa-primary', t('button'), onDownload));
    if (anyStored()) btns.appendChild(button('pa-btn', t('del'), onDelete));
    box.appendChild(btns);
  }

  // ---------- Public ----------

  function render(parent, lang) {
    try {
      if (!parent || typeof parent.appendChild !== 'function') return;
      if (!api()) return;
      lastLang = lang === 'sv' ? 'sv' : 'ar';
      var box = el('section', 'pa-section pa-offline');
      box.setAttribute('dir', lastLang === 'ar' ? 'rtl' : 'ltr');
      box.setAttribute('lang', lastLang);
      box.appendChild(el('h2', 'pa-heading', t('heading')));
      parent.appendChild(box);
      sectionEl = box;
      if (check === 'none') startCheck();
      drawFresh();
    } catch (err) {
      warn('render failed', err);
    }
  }

  function close() {
    try {
      closeGen++;
      checkToken++;
      check = 'none';
      statusRes = null;
      sizeRes = null;
      confirming = false;
      lines.failure = false;
      lines.afterDelete = false;
      sectionEl = null;
    } catch (err) {
      warn('close failed', err);
    }
  }

  window.ArabyoOffline = { render: render, close: close };
})();
