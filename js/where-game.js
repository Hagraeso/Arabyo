// Arabyo: the «فين الصورة؟» (where is the picture?) game for level 0.
//
// Only items whose image, Arabic audio and Swedish audio are all stored in
// the cache 'arabyo-content-level-0-v<contentVersion>' are used (all items if
// the Cache API is missing). Until at least 3 such items exist, nothing new
// is shown and the check runs again every 5 seconds. Then a large play button
// appears. A round is 6 questions: new A, new B, review A, new C, review B,
// review C, then one large star. Every icon is an inline SVG with no text:
// nothing written appears on the child's screens.
//
// Any failure is logged with console.warn only; the child never sees an error.
(function () {
  'use strict';

  var LEVEL = 0;
  var MIN_ITEMS = 3;
  var RECHECK_MS = 5000;
  var AUDIO_FALLBACK_MS = 1500; // wait used when a sound cannot play
  var AUDIO_OVERALL_MS = 4000;  // safety cap for one sound, from the start of loading
  var STAR_MS = 3000;

  function warn(msg, err) {
    console.warn('Arabyo game: ' + msg, err === undefined ? '' : err);
  }

  // ---------- Icons (inline SVG, no text) ----------

  var SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" ';

  var ICON_PLAY = SVG_OPEN + 'viewBox="0 0 100 100">' +
    '<circle cx="50" cy="50" r="48" fill="#7cc4b0"/>' +
    '<path d="M39 28 L74 50 L39 72 Z" fill="#ffffff" stroke="#ffffff" stroke-width="6" stroke-linejoin="round"/>' +
    '</svg>';

  var ICON_SPEAKER = SVG_OPEN + 'viewBox="0 0 100 100">' +
    '<circle cx="50" cy="50" r="48" fill="#f4a259"/>' +
    '<path d="M24 41 H36 L52 27 V73 L36 59 H24 Z" fill="#ffffff" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>' +
    '<path d="M61 39 Q68 50 61 61" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/>' +
    '<path d="M69 31 Q81 50 69 69" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/>' +
    '</svg>';

  // Swedish flag: blue field, yellow Nordic cross (proportions 16:10).
  var ICON_SV_FLAG = SVG_OPEN + 'viewBox="0 0 16 10">' +
    '<rect width="16" height="10" fill="#006aa7"/>' +
    '<rect x="5" width="2" height="10" fill="#fecc00"/>' +
    '<rect y="4" width="16" height="2" fill="#fecc00"/>' +
    '</svg>';

  var ICON_STAR = SVG_OPEN + 'viewBox="0 0 100 100">' +
    '<path d="M50 6 L62.9 34.6 L94 37.9 L70.7 58.9 L77.2 89.6 L50 74 L22.8 89.6 L29.3 58.9 L6 37.9 L37.1 34.6 Z" ' +
    'fill="#ffd23f" stroke="#f4a259" stroke-width="4" stroke-linejoin="round"/>' +
    '</svg>';

  // ---------- Content and availability ----------

  function getJson(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
      return res.json();
    });
  }

  // Resolves to the available items of level 0, in level.json order, each as
  // { word, image, audioAr, audioSv } with clean absolute URLs.
  function loadAvailableItems() {
    var contentBase = new URL('content/', document.baseURI).href;
    var version, levelHref;
    return getJson(new URL('levels.json', contentBase).href)
      .then(function (data) {
        var levels = data && data.levels;
        var entry = null;
        for (var i = 0; Array.isArray(levels) && i < levels.length; i++) {
          if (levels[i] && levels[i].level === LEVEL) { entry = levels[i]; break; }
        }
        if (!entry || typeof entry.contentVersion !== 'number' || !entry.folder || !entry.file) {
          throw new Error('level ' + LEVEL + ' missing from levels.json');
        }
        version = entry.contentVersion;
        var folderHref = new URL(entry.folder + '/', contentBase).href;
        levelHref = new URL(entry.file, folderHref).href;
        return getJson(levelHref);
      })
      .then(function (level) {
        var raw = (level && Array.isArray(level.items)) ? level.items : [];
        var items = [];
        raw.forEach(function (item) {
          if (!item || typeof item.image !== 'string' || !item.image ||
              typeof item.audioAr !== 'string' || !item.audioAr ||
              typeof item.audioSv !== 'string' || !item.audioSv) {
            return;
          }
          // Paths in the level file are relative to the level's folder.
          items.push({
            word: typeof item.word === 'string' ? item.word : '',
            image: new URL(item.image, levelHref).href,
            audioAr: new URL(item.audioAr, levelHref).href,
            audioSv: new URL(item.audioSv, levelHref).href
          });
        });
        if (!('caches' in window) || !window.caches) return items;
        return window.caches.open('arabyo-content-level-' + LEVEL + '-v' + version)
          .then(function (cache) {
            return Promise.all(items.map(function (item) {
              return Promise.all([
                cache.match(item.image),
                cache.match(item.audioAr),
                cache.match(item.audioSv)
              ]).then(function (hits) {
                return (hits[0] && hits[1] && hits[2]) ? item : null;
              });
            }));
          })
          .then(function (list) {
            return list.filter(function (item) { return item !== null; });
          });
      });
  }

  // ---------- Audio: one shared element, files played as Blob URLs ----------

  var audio = null;
  var objectUrl = null;
  var playToken = 0;
  var finishCurrent = null; // resolves the promise of the sound now playing

  function getAudio() {
    if (!audio) {
      audio = new Audio();
      audio.preload = 'auto';
    }
    return audio;
  }

  function setObjectUrl(url) {
    if (objectUrl) {
      try { URL.revokeObjectURL(objectUrl); } catch (err) { warn('revoke failed', err); }
    }
    objectUrl = url;
  }

  // A tiny silent WAV, played inside the play-button tap so iOS Safari lets
  // this same element play later without a tap.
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

  function unlockAudio() {
    try {
      var a = getAudio();
      playToken++;
      stopCurrent();
      setObjectUrl(URL.createObjectURL(silentWavBlob()));
      a.src = objectUrl;
      var p = a.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function (err) { warn('audio unlock failed', err); });
      }
    } catch (err) {
      warn('audio unlock failed', err);
    }
  }

  function stopCurrent() {
    try {
      if (audio) audio.pause();
    } catch (err) {
      warn('pause failed', err);
    }
    if (finishCurrent) {
      var f = finishCurrent;
      finishCurrent = null;
      f();
    }
  }

  // Plays one file. A new sound stops the one playing. The returned promise
  // never rejects and always settles exactly once, on the first of: the sound
  // ends, an audio error, a play() rejection, a fetch/blob failure (after
  // AUDIO_FALLBACK_MS), a newer sound replacing this one, or the overall
  // AUDIO_OVERALL_MS timer started before anything is fetched.
  function playSound(url) {
    var token = ++playToken;
    stopCurrent();
    return new Promise(function (resolve) {
      var settled = false;
      var timer = null;
      var listenEl = null;

      function onEnded() { settle(); }
      function onError() { failed(listenEl ? listenEl.error : null); }

      function removeListeners() {
        if (!listenEl) return;
        try {
          listenEl.removeEventListener('ended', onEnded);
          listenEl.removeEventListener('error', onError);
        } catch (err) {
          warn('could not remove audio listeners', err);
        }
        listenEl = null;
      }

      function settle() {
        if (settled) return;
        settled = true;
        if (timer) { clearTimeout(timer); timer = null; }
        removeListeners();
        if (finishCurrent === settle) finishCurrent = null;
        resolve();
      }

      // Loading or playback failed: wait AUDIO_FALLBACK_MS, then settle.
      function failed(err) {
        warn('could not play ' + url, err);
        if (settled) return;
        removeListeners();
        if (timer) clearTimeout(timer);
        timer = setTimeout(settle, AUDIO_FALLBACK_MS);
      }

      try {
        finishCurrent = settle;
        timer = setTimeout(settle, AUDIO_OVERALL_MS);

        fetch(url)
          .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.blob();
          })
          .then(function (blob) {
            // A newer sound started, or this one already settled: leave the
            // shared element alone.
            if (token !== playToken || settled) { settle(); return; }
            var newUrl = URL.createObjectURL(blob);
            if (token !== playToken || settled) {
              try { URL.revokeObjectURL(newUrl); } catch (err) { warn('revoke failed', err); }
              settle();
              return;
            }
            var a = getAudio();
            setObjectUrl(newUrl);
            listenEl = a;
            a.addEventListener('ended', onEnded);
            a.addEventListener('error', onError);
            a.src = objectUrl;
            var p = a.play();
            if (p && typeof p.catch === 'function') {
              p.catch(function (err) {
                if (token === playToken) failed(err); else settle();
              });
            }
          })
          .catch(function (err) {
            if (token === playToken) failed(err); else settle();
          });
      } catch (err) {
        failed(err);
      }
    });
  }

  // For callers that ignore the result: a second safety net so nothing is
  // ever left as an unhandled rejection.
  function playQuiet(url) {
    try {
      playSound(url).catch(function (err) { warn('sound failed ' + url, err); });
    } catch (err) {
      warn('sound failed ' + url, err);
    }
  }

  // ---------- Helpers ----------

  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function el(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function iconButton(className, svg, label) {
    var b = el('button', className);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.innerHTML = svg;
    return b;
  }

  // ---------- Game ----------

  var root = null;
  var available = [];
  var inRound = false;

  function clearRoot() {
    while (root.firstChild) root.removeChild(root.firstChild);
  }

  function showPlayButton() {
    clearRoot();
    inRound = false;
    root.hidden = false;
    var play = iconButton('wg-play', ICON_PLAY, 'play');
    play.addEventListener('click', function () {
      if (inRound) return;
      inRound = true;
      unlockAudio(); // inside the tap, so iOS allows later playback
      try {
        startRound();
      } catch (err) {
        warn('round failed to start', err);
        inRound = false;
        showPlayButton();
      }
    });
    root.appendChild(play);
  }

  function startRound() {
    var pool = available.slice();
    var A = pool[0], B = pool[1], C = pool[2];
    var questions = [
      { item: A, review: false },
      { item: B, review: false },
      { item: A, review: true },
      { item: C, review: false },
      { item: B, review: true },
      { item: C, review: true }
    ];
    var index = 0;

    function next() {
      if (index >= questions.length) {
        showStar();
        return;
      }
      var q = questions[index++];
      showQuestion(q.item, q.review ? 3 : 2, pool, next);
    }
    next();
  }

  function showQuestion(item, count, pool, onDone) {
    clearRoot();
    var busy = false;
    var advanced = false;
    var wrongCount = 0;

    var others = shuffle(pool.filter(function (other) { return other !== item; }));
    var choices = shuffle([item].concat(others.slice(0, count - 1)));

    var controls = el('div', 'wg-controls');
    var speaker = iconButton('wg-speaker', ICON_SPEAKER, 'listen');
    var flag = iconButton('wg-sv', ICON_SV_FLAG, 'svenska');
    controls.appendChild(speaker);
    controls.appendChild(flag);

    var board = el('div', 'wg-board wg-count-' + choices.length);
    var correctCard = null;

    choices.forEach(function (choice) {
      var card = el('button', 'wg-card');
      card.type = 'button';
      if (choice.word) card.setAttribute('aria-label', choice.word);
      var img = el('img');
      img.src = choice.image;
      img.alt = '';
      img.draggable = false;
      img.addEventListener('error', function () { warn('image failed ' + choice.image); });
      card.appendChild(img);
      if (choice === item) correctCard = card;

      card.addEventListener('click', function () {
        if (busy) return;
        if (choice === item) {
          busy = true;
          card.classList.remove('pulse');
          card.classList.add('correct');
          var advance = function () {
            if (advanced) return;
            advanced = true;
            try { onDone(); } catch (err) { warn('next question failed', err); returnToStart(); }
          };
          var p;
          try {
            p = playSound(item.audioAr);
          } catch (err) {
            warn('correct-answer audio failed', err);
            p = new Promise(function (r) { setTimeout(r, AUDIO_FALLBACK_MS); });
          }
          p.then(advance, function (err) {
            warn('correct-answer audio failed', err);
            advance();
          });
        } else {
          card.classList.remove('shake');
          void card.offsetWidth; // restart the animation
          card.classList.add('shake');
          playQuiet(item.audioAr);
          wrongCount++;
          if (wrongCount >= 2 && correctCard) correctCard.classList.add('pulse');
        }
      });
      card.addEventListener('animationend', function (e) {
        if (e.animationName === 'wg-shake' || e.animationName === 'wg-shake-rm') {
          card.classList.remove('shake');
        }
      });
      board.appendChild(card);
    });

    speaker.addEventListener('click', function () {
      if (busy) return;
      playQuiet(item.audioAr);
    });
    flag.addEventListener('click', function () {
      if (busy) return;
      playQuiet(item.audioSv);
    });

    root.appendChild(controls);
    root.appendChild(board);
    playQuiet(item.audioAr);
  }

  function showStar() {
    clearRoot();
    var star = el('div', 'wg-star');
    star.innerHTML = ICON_STAR;
    root.appendChild(star);
    setTimeout(function () {
      try { showPlayButton(); } catch (err) { warn('could not show play button', err); }
    }, STAR_MS);
  }

  function returnToStart() {
    try { showPlayButton(); } catch (err) { warn('could not show play button', err); }
  }

  // ---------- Start ----------

  function check() {
    var p;
    try {
      p = loadAvailableItems();
    } catch (err) {
      warn('availability check failed', err);
      setTimeout(check, RECHECK_MS);
      return;
    }
    p.then(function (items) {
      if (items.length >= MIN_ITEMS) {
        available = items;
        showPlayButton();
      } else {
        setTimeout(check, RECHECK_MS);
      }
    }).catch(function (err) {
      warn('availability check failed', err);
      setTimeout(check, RECHECK_MS);
    });
  }

  function init() {
    try {
      if (typeof fetch !== 'function' || typeof Promise !== 'function') {
        warn('fetch or Promise missing; game not started');
        return;
      }
      root = el('div', 'wg-root');
      root.hidden = true;
      document.body.appendChild(root);
      check();
    } catch (err) {
      warn('init failed', err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
