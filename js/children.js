// Arabyo: the child picker and the active-child corner button.
//
// At start (DOMContentLoaded, or at once if the page is already loaded) the
// children come from window.ArabyoProgress.listChildren():
//   - 0 children: nothing is shown and nothing is written; recordAnswer
//     creates 'child-1' later, as before.
//   - 1 child: setActiveChild is called for it unless activeChildId() already
//     returns it; nothing new is shown.
//   - 2 or more: the picker is shown at once, above the game.
//
// Picker (showPicker): a full-screen layer, class cp-root, with one large
// round button per child in listChildren order. Each button holds only the
// child's animal photo, content/level-0/photos/<animal>.jpg (URL built from
// document.baseURI). When the animal id is not made of a-z, 0-9 and '-', or
// the photo fails to load, the button is a plain coloured circle. No text is
// shown anywhere and there is no way to close the picker except choosing a
// child. A tap calls setActiveChild(id); on success the picker is removed and
// the corner button shows; on failure the picker stays.
//
// Corner button (refresh): while 2 or more children exist, a child chosen
// here is still in the list and the picker is hidden, a small round button
// with the active child's photo sits in the top left corner. A tap does
// nothing while window.ArabyoWhereGame.isBusy() is true (correct-answer
// feedback); otherwise window.ArabyoWhereGame.toStart() ends any round and
// the picker is shown.
//
// hidePicker() removes the picker if it is shown and changes no child. At the
// start of refresh() the active child is read again from
// ArabyoProgress.activeChildId() (used when that child is in the list), and a
// picker that is no longer in the document is forgotten.
//
// Both layers are placed in the page before the letters board, so the board
// covers them. This file writes nothing itself; only setActiveChild in
// js/progress.js saves the choice. Any failure is logged with console.warn
// only; the child never sees an error.
(function () {
  'use strict';

  var PHOTO_DIR = 'content/level-0/photos/';
  var ANIMAL_RE = /^[a-z0-9-]+$/;
  var PALETTE = ['#7cc4b0', '#f4a259', '#ffd23f', '#9ec1e8', '#e88fa0', '#b8d98a'];

  var activeId = null;
  var picker = null;
  var corner = null;

  function warn(msg, err) {
    console.warn('Arabyo children: ' + msg, err === undefined ? '' : err);
  }

  function api() {
    var p = window.ArabyoProgress;
    return (p && typeof p === 'object') ? p : null;
  }

  // The children list, or null when it cannot be read.
  function readList() {
    var p = api();
    if (!p || typeof p.listChildren !== 'function') {
      warn('ArabyoProgress.listChildren missing');
      return null;
    }
    try {
      var list = p.listChildren();
      return Array.isArray(list) ? list : null;
    } catch (err) {
      warn('could not list children', err);
      return null;
    }
  }

  function hasId(list, id) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function removeNode(node) {
    try {
      if (node && node.parentNode) node.parentNode.removeChild(node);
    } catch (err) {
      warn('could not remove a layer', err);
    }
  }

  // Inserts node before the letters board, so the board stays above it.
  function place(node) {
    var board = document.querySelector('.lb-root');
    document.body.insertBefore(node, board && board.parentNode === document.body ? board : null);
  }

  // Fills button with the child's photo over a plain palette circle.
  function fillFace(button, child, index) {
    button.style.backgroundColor = PALETTE[index % PALETTE.length];
    var animal = child && child.animal;
    if (typeof animal !== 'string' || !ANIMAL_RE.test(animal)) return;
    var img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.addEventListener('error', function () {
      warn('photo failed for ' + animal);
      removeNode(img);
    });
    img.src = new URL(PHOTO_DIR + animal + '.jpg', document.baseURI).href;
    button.appendChild(img);
  }

  function choose(id) {
    var p = api();
    var ok = false;
    try {
      ok = !!(p && typeof p.setActiveChild === 'function' && p.setActiveChild(id) === true);
    } catch (err) {
      warn('could not choose child ' + id, err);
      return;
    }
    if (!ok) {
      warn('child ' + id + ' could not be chosen');
      return;
    }
    activeId = id;
    removeNode(picker);
    picker = null;
    refresh();
  }

  function showPicker() {
    try {
      var list = readList();
      if (!list) return;
      removeNode(picker);
      picker = null;
      removeNode(corner);
      corner = null;

      var rootEl = document.createElement('div');
      rootEl.className = 'cp-root';
      var listEl = document.createElement('div');
      listEl.className = 'cp-list';
      list.forEach(function (child, index) {
        if (!child || typeof child.id !== 'string') return;
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'cp-child';
        b.setAttribute('aria-label', (typeof child.name === 'string' && child.name) ? child.name : 'child');
        fillFace(b, child, index);
        b.addEventListener('click', function () { choose(child.id); });
        listEl.appendChild(b);
      });
      rootEl.appendChild(listEl);
      place(rootEl);
      picker = rootEl;
    } catch (err) {
      warn('could not show the picker', err);
    }
  }

  function onCorner() {
    var g = window.ArabyoWhereGame;
    try {
      if (g && typeof g.isBusy === 'function' && g.isBusy()) return;
    } catch (err) {
      warn('isBusy failed', err);
      return;
    }
    if (g && typeof g.toStart === 'function') {
      var ok;
      try {
        ok = g.toStart();
      } catch (err) {
        warn('toStart failed', err);
      }
      if (ok === false) return;
    }
    showPicker();
  }

  function hidePicker() {
    removeNode(picker);
    picker = null;
  }

  function refresh() {
    try {
      var list = readList();
      try {
        var p = api();
        var id = (p && typeof p.activeChildId === 'function') ? p.activeChildId() : null;
        if (list && hasId(list, id)) activeId = id;
      } catch (err) {
        warn('could not read the active child', err);
      }
      if (picker && !document.body.contains(picker)) picker = null;
      var child = list ? hasId(list, activeId) : null;
      if (!list || list.length < 2 || !child || picker || document.querySelector('.cp-root')) {
        removeNode(corner);
        corner = null;
        return;
      }
      removeNode(corner);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'cp-corner';
      b.setAttribute('aria-label', 'children');
      var index = 0;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].id === activeId) { index = i; break; }
      }
      fillFace(b, child, index);
      b.addEventListener('click', onCorner);
      place(b);
      corner = b;
    } catch (err) {
      warn('could not update the corner button', err);
    }
  }

  function init() {
    var p = api();
    if (!p || typeof p.listChildren !== 'function') {
      warn('ArabyoProgress missing; no picker');
      return;
    }
    var list;
    try {
      list = p.listChildren();
    } catch (err) {
      warn('could not list children', err);
      return;
    }
    if (!Array.isArray(list) || list.length === 0) return;
    if (list.length === 1) {
      var id = list[0] && list[0].id;
      try {
        var current = typeof p.activeChildId === 'function' ? p.activeChildId() : null;
        if (current !== id) {
          if (typeof p.setActiveChild !== 'function' || p.setActiveChild(id) !== true) {
            warn('only child could not be made active');
            return;
          }
        }
        activeId = id;
      } catch (err) {
        warn('could not make the only child active', err);
      }
      return;
    }
    showPicker();
  }

  window.ArabyoChildren = { showPicker: showPicker, refresh: refresh, hidePicker: hidePicker };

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
