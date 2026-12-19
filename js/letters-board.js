// Arabyo: the letters board.
//
// The board is the one agreed exception described in docs/curriculum.md: the
// 28 letters in order, each shown big with its marked name below, and the
// recorded name played when the child taps it. It records no progress and is
// not part of the levels.
//
// Loading: open() loads content/letters/letterNames.json (URL built from
// document.baseURI) once and keeps it in memory. A failed load is forgotten,
// so a later open() tries again. While the board is open or loading, open()
// does nothing.
//
// Tiles: one button per entry of the letters array, in the file's order. The
// board uses dir rtl, so the first letter is at the top right and the letters
// run right to left, row by row. Each tile shows the entry's letter big and
// its marked name smaller below it, both taken only from letterNames.json;
// no letter or name is written in this file. Each tile's aria-label is its
// name. Entries without a letter, name or file are skipped with a warning.
// A tile never grows, glows or changes class on tap; only the CSS press-in
// effect (class press-toy) shows while a finger is on it. One passive, empty
// touchstart listener on the board lets :active work in iPad Safari.
//
// Sound: the sound for an entry is content/letters/ plus only the file name
// at the end of its file field (for example '/audio/letters/alef.mp3' becomes
// content/letters/alef.mp3). One shared Audio element is used; inside the tap
// the sound playing is stopped, src is set and play() is called, so iPad
// Safari allows it. Offline, the files come from the shell cache.
//
// House button: a big house icon (inline SVG with no text) in the top corner
// at the start of the reading direction (top right) calls close(). close()
// stops any sound and removes the board, so the start screen underneath shows
// exactly as it was.
//
// Failures: if letterNames.json cannot be loaded or has no letters, open()
// shows nothing and the start screen stays. Every failure is logged with
// console.warn only; the child never sees an error.
//
// No progress: this file never calls window.ArabyoProgress and never writes
// localStorage.
//
// Scrolling: if the board is taller than the screen (on a phone), only the
// tile area scrolls up and down inside the board; the house button stays in
// place and the page itself never scrolls.
(function () {
  'use strict';

  var DATA_PATH = 'content/letters/letterNames.json';
  var AUDIO_DIR = 'content/letters/';

  var ICON_HOME = '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" viewBox="0 0 100 100">' +
    '<circle cx="50" cy="50" r="48" fill="#7cc4b0"/>' +
    '<path d="M50 22 L78 47 L70 47 L70 76 L57 76 L57 59 L43 59 L43 76 L30 76 L30 47 L22 47 Z" ' +
    'fill="#ffffff" stroke="#ffffff" stroke-width="4" stroke-linejoin="round"/>' +
    '</svg>';

  function warn(msg, err) {
    console.warn('Arabyo letters: ' + msg, err === undefined ? '' : err);
  }

  var dataPromise = null;
  var root = null;
  var loading = false;
  var audio = null;

  function loadData() {
    if (!dataPromise) {
      dataPromise = fetch(new URL(DATA_PATH, document.baseURI).href)
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + DATA_PATH);
          return res.json();
        });
      dataPromise.catch(function () { dataPromise = null; });
    }
    return dataPromise;
  }

  function isText(v) {
    return typeof v === 'string' && v.length > 0;
  }

  function soundUrl(file) {
    return new URL(AUDIO_DIR + file.slice(file.lastIndexOf('/') + 1), document.baseURI).href;
  }

  function getAudio() {
    if (!audio) audio = new Audio();
    return audio;
  }

  function play(url) {
    try {
      var a = getAudio();
      a.pause();
      a.src = url;
      var p = a.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function (err) { warn('could not play ' + url, err); });
      }
    } catch (err) {
      warn('could not play ' + url, err);
    }
  }

  function stopSound() {
    if (!audio) return;
    try {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    } catch (err) {
      warn('could not stop sound', err);
    }
  }

  function makeTile(entry) {
    var tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'lb-tile press-toy';
    tile.setAttribute('aria-label', entry.name);
    var letter = document.createElement('span');
    letter.className = 'lb-letter';
    letter.textContent = entry.letter;
    var name = document.createElement('span');
    name.className = 'lb-name';
    name.textContent = entry.name;
    tile.appendChild(letter);
    tile.appendChild(name);
    var url = soundUrl(entry.file);
    tile.addEventListener('click', function () { play(url); });
    return tile;
  }

  function build(letters) {
    var board = document.createElement('div');
    board.className = 'lb-root';
    board.setAttribute('dir', 'rtl');

    var home = document.createElement('button');
    home.type = 'button';
    home.className = 'lb-home';
    home.setAttribute('aria-label', 'home');
    home.innerHTML = ICON_HOME;
    home.addEventListener('click', function () { close(); });

    var grid = document.createElement('div');
    grid.className = 'lb-grid';
    for (var i = 0; i < letters.length; i++) {
      var entry = letters[i];
      if (!entry || !isText(entry.letter) || !isText(entry.name) || !isText(entry.file)) {
        warn('skipped letter entry ' + i);
        continue;
      }
      grid.appendChild(makeTile(entry));
    }

    board.appendChild(home);
    board.appendChild(grid);
    board.addEventListener('touchstart', function () {}, { passive: true });
    return board;
  }

  function open() {
    try {
      if (root || loading) return;
      if (typeof fetch !== 'function' || typeof Promise !== 'function') {
        warn('fetch or Promise missing; board not shown');
        return;
      }
      loading = true;
      loadData()
        .then(function (data) {
          loading = false;
          if (root) return;
          var letters = data && data.letters;
          if (!Array.isArray(letters) || letters.length === 0) {
            warn('letterNames.json has no letters');
            return;
          }
          var board = build(letters);
          document.body.appendChild(board);
          root = board;
        })
        .catch(function (err) {
          loading = false;
          warn('could not open the letters board', err);
        });
    } catch (err) {
      loading = false;
      warn('could not open the letters board', err);
    }
  }

  function close() {
    try {
      stopSound();
      if (root && root.parentNode) root.parentNode.removeChild(root);
    } catch (err) {
      warn('could not close the letters board', err);
    }
    root = null;
  }

  window.ArabyoLetters = { open: open, close: close };
})();
