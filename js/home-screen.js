// Arabyo: the iPad/iPhone Home Screen steps in the parents' area.
//
// js/parents.js calls window.ArabyoHomeScreen.render(parent, lang) right
// below the backup reminder line. On an iPad, iPhone or iPod (or iPadOS
// presenting as a Mac: platform 'MacIntel' with more than one touch point)
// that is not running from the Home Screen (navigator.standalone, or the
// display-mode standalone media query), it appends one section, class
// 'pa-section pa-homescreen': a heading, three steps (each a small drawing
// without text and a line of text) and a warning line. Otherwise it appends
// nothing. render returns true when it appended the section, else false.
//
// Texts are in TEXT below, in Arabic (Modern Standard Arabic without
// tashkeel: these screens are for adults) and Swedish; lang 'sv' gives
// Swedish, any other value Arabic. Only existing classes are used, so no CSS
// is needed. Nothing leaves the device. Any failure is logged with
// console.warn only and render then returns false.

(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';

  var TEXT = {
    heading: {
      ar: 'أضف Arabyo إلى الشاشة الرئيسية',
      sv: 'Lägg till Arabyo på hemskärmen'
    },
    step1: {
      ar: 'اضغط زر المشاركة',
      sv: 'Tryck på Dela'
    },
    step2: {
      ar: 'اختر «إضافة إلى الشاشة الرئيسية»',
      sv: 'Välj ”Lägg till på hemskärmen”'
    },
    step3: {
      ar: 'اضغط «إضافة»',
      sv: 'Tryck på ”Lägg till”'
    },
    warning: {
      ar: 'قد يحذف Safari تقدم التطبيق بعد أسبوع دون استخدام، إلا إذا كان التطبيق على الشاشة الرئيسية.',
      sv: 'Safari kan radera appens framsteg efter en vecka utan användning, om appen inte ligger på hemskärmen.'
    }
  };

  // Drawings, one per step: lists of [tag, attributes]. No text inside.
  var DRAWINGS = {
    // Share icon: a square open at the top with an arrow up out of it.
    step1: [
      ['path', { d: 'M8 10H6v10h12V10h-2' }],
      ['path', { d: 'M12 15V3' }],
      ['path', { d: 'M8 7l4-4 4 4' }]
    ],
    // A rounded square with a plus.
    step2: [
      ['rect', { x: '4', y: '4', width: '16', height: '16', rx: '4' }],
      ['path', { d: 'M12 8v8M8 12h8' }]
    ],
    // A rounded button shape.
    step3: [
      ['rect', { x: '2', y: '8', width: '20', height: '8', rx: '4' }]
    ]
  };

  function warn(message, err) {
    try {
      if (err === undefined) console.warn('Arabyo home screen: ' + message);
      else console.warn('Arabyo home screen: ' + message, err);
    } catch (e) { /* ignore */ }
  }

  function nav() {
    try {
      return typeof navigator !== 'undefined' && navigator ? navigator : null;
    } catch (err) {
      return null;
    }
  }

  function isAppleMobile() {
    var n = nav();
    if (!n) return false;
    var ua = '';
    try { ua = String(n.userAgent || ''); } catch (err) { ua = ''; }
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    try {
      return n.platform === 'MacIntel' && n.maxTouchPoints > 1;
    } catch (err) {
      return false;
    }
  }

  function isStandalone() {
    var n = nav();
    try {
      if (n && n.standalone === true) return true;
    } catch (err) { /* ignore */ }
    try {
      return typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches === true;
    } catch (err) {
      return false;
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function drawing(key) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '40');
    svg.setAttribute('height', '40');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    DRAWINGS[key].forEach(function (part) {
      var shape = document.createElementNS(SVG_NS, part[0]);
      Object.keys(part[1]).forEach(function (name) {
        shape.setAttribute(name, part[1][name]);
      });
      svg.appendChild(shape);
    });
    return svg;
  }

  function render(parent, lang) {
    try {
      if (!parent || typeof parent.appendChild !== 'function') return false;
      if (!isAppleMobile() || isStandalone()) return false;
      var l = lang === 'sv' ? 'sv' : 'ar';
      var box = el('section', 'pa-section pa-homescreen');
      box.setAttribute('dir', l === 'ar' ? 'rtl' : 'ltr');
      box.setAttribute('lang', l);
      box.appendChild(el('h2', 'pa-heading', TEXT.heading[l]));
      ['step1', 'step2', 'step3'].forEach(function (key) {
        var row = el('div', 'pa-row');
        row.appendChild(drawing(key));
        row.appendChild(el('p', 'pa-label', TEXT[key][l]));
        box.appendChild(row);
      });
      box.appendChild(el('p', 'pa-note', TEXT.warning[l]));
      parent.appendChild(box);
      return true;
    } catch (err) {
      warn('render failed', err);
      return false;
    }
  }

  window.ArabyoHomeScreen = { render: render };
})();
