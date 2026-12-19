// Arabyo app shell: register the service worker so the app installs and works offline.
//
// Level content: every level listed in content/levels.json has its own cache
// 'arabyo-content-level-<n>-v<contentVersion>' holding its level file and
// every image and sound in it. A download stores the level file first, then
// only the files still missing, one at a time, so an interrupted download
// resumes with the missing files on the next run. Only when a level is
// complete are older versions of that same level deleted; other levels and
// the shell cache are never touched here.
//
// On load (when online) the app downloads level 0 and, for each child, the
// child's current level and the next one in levels.json order.
//
// window.ArabyoContent (for the parents' area) has status(), missingSize(),
// downloadAll(onProgress) and deleteAll(). Their Promises never reject.
// status() and missingSize() only read: they use caches.keys() and
// caches.match(), never caches.open(). Every download run and every deleteAll
// waits in one queue for the job before it. localStorage
// 'arabyo-content-ready' holds { day, versions } for the day every level was
// first complete; a check that overlaps a delete never writes it.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function (err) {
      console.warn('Service worker registration failed:', err);
    });
  });
}

(function () {
  var CONTENT_PREFIX = 'arabyo-content-';
  var READY_KEY = 'arabyo-content-ready';
  var FIELDS = ['image', 'audioAr', 'audioSv'];
  var HEAD_AT_ONCE = 4;

  // deleteCount goes up when deleteAll starts, deleteDone when it ends, so a
  // delete is running while they differ.
  var deleteCount = 0;
  var deleteDone = 0;
  var queue = Promise.resolve();

  function warn(msg, err) {
    console.warn('Arabyo content: ' + msg, err === undefined ? '' : err);
  }

  function hasCaches() {
    return typeof window.caches === 'object' && window.caches !== null;
  }

  function canMatch() {
    return hasCaches() && typeof window.caches.match === 'function';
  }

  function isOffline() {
    return navigator.onLine === false;
  }

  function deleting() {
    return deleteCount !== deleteDone;
  }

  // The delete counters when a check or run starts.
  function snapshot() {
    return { count: deleteCount, done: deleteDone };
  }

  // True when no delete was running at the start and none started or ended
  // since then.
  function canWrite(t) {
    return t.count === t.done && deleteCount === t.count && deleteDone === t.done && !deleting();
  }

  // Calls fn and turns a throw or a rejection into fallback.
  function safe(fn, fallback) {
    var p;
    try {
      p = Promise.resolve(fn());
    } catch (err) {
      warn('unexpected error', err);
      return Promise.resolve(fallback);
    }
    return p.then(null, function (err) {
      warn('unexpected error', err);
      return fallback;
    });
  }

  // Runs fn after the job before it, whether that one succeeded or failed.
  function enqueue(fn) {
    var run = queue.then(function () { return fn(); }, function () { return fn(); });
    queue = run.then(function () {}, function () {});
    return run;
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function sameOrigin(href) {
    try {
      return new URL(href).origin === window.location.origin;
    } catch (err) {
      return false;
    }
  }

  function requestPersistence() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        var p = navigator.storage.persist();
        if (p && typeof p.catch === 'function') {
          p.catch(function (err) { warn('persist() failed', err); });
        }
      }
    } catch (err) {
      warn('persist() failed', err);
    }
  }

  // ---------- Levels ----------

  // levels.json by its clean URL with cache: 'no-store'; the service worker
  // fetches it from the network and keeps one offline copy under that URL.
  // Resolves { ok, levels }, each level without its file list yet.
  function loadList() {
    var base = document.baseURI;
    var url = new URL('content/levels.json', base).href;
    return fetch(url, { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
        return res.json();
      })
      .then(function (data) {
        var entries = data && Array.isArray(data.levels) ? data.levels : [];
        var levels = [];
        var seen = {};
        entries.forEach(function (e) {
          if (!e || typeof e.level !== 'number' || Math.floor(e.level) !== e.level || e.level < 0 ||
              typeof e.folder !== 'string' || !e.folder || typeof e.file !== 'string' || !e.file ||
              typeof e.contentVersion !== 'number' || !isFinite(e.contentVersion)) {
            warn('skipping an invalid entry in levels.json');
            return;
          }
          if (seen[e.level]) {
            warn('level ' + e.level + ' is listed twice in levels.json');
            return;
          }
          seen[e.level] = true;
          var folderHref = new URL('content/' + e.folder + '/', base).href;
          var levelHref = new URL(e.file, folderHref).href;
          var ok = sameOrigin(levelHref);
          if (!ok) warn('level ' + e.level + ' file is not on this site');
          levels.push({
            level: e.level,
            contentVersion: e.contentVersion,
            cacheName: CONTENT_PREFIX + 'level-' + e.level + '-v' + e.contentVersion,
            levelHref: levelHref,
            sameSite: ok,
            hrefs: null,
            levelRes: null
          });
        });
        return { ok: true, levels: levels };
      })
      .then(null, function (err) {
        warn('could not read levels.json', err);
        return { ok: false, levels: [] };
      });
  }

  // Reads the level file (network first, then the current cache) and sets
  // L.hrefs to the level file plus every image and sound, or null.
  function readLevel(L) {
    if (!L.sameSite) return Promise.resolve(L);
    function fromCache() {
      L.levelRes = null;
      if (!canMatch()) throw new Error('caches.match is not available');
      return window.caches.match(L.levelHref, { cacheName: L.cacheName }).then(function (res) {
        if (!res) throw new Error('level ' + L.level + ' file not stored');
        return res.json();
      });
    }
    var fromNet = isOffline() ? Promise.reject(new Error('offline')) :
      fetch(L.levelHref + '?v=' + L.contentVersion, { cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + L.levelHref);
        L.levelRes = res.clone();
        return res.json();
      });
    return fromNet
      .then(null, fromCache)
      .then(function (data) {
        // Asset paths are relative to the level's folder, the folder of the
        // level file itself.
        var seen = {};
        var hrefs = [];
        function add(href) {
          if (seen[href]) return;
          seen[href] = true;
          if (!sameOrigin(href)) {
            warn('skipping a file not on this site: ' + href);
            return;
          }
          hrefs.push(href);
        }
        add(L.levelHref);
        var items = data && Array.isArray(data.items) ? data.items : [];
        items.forEach(function (item) {
          FIELDS.forEach(function (field) {
            if (item && typeof item[field] === 'string' && item[field]) {
              add(new URL(item[field], L.levelHref).href);
            }
          });
        });
        L.hrefs = hrefs;
        return L;
      })
      .then(null, function (err) {
        warn('level ' + L.level + ' file list unknown', err);
        L.hrefs = null;
        L.levelRes = null;
        return L;
      });
  }

  function readAll(levels) {
    return Promise.all(levels.map(readLevel));
  }

  function versionsOf(levels) {
    return levels.map(function (L) { return L.level + ':' + L.contentVersion; }).join(',');
  }

  // ---------- Read only (never caches.open) ----------

  function cacheKeys() {
    if (!hasCaches() || typeof window.caches.keys !== 'function') return Promise.resolve([]);
    return window.caches.keys().then(function (names) {
      return Array.isArray(names) ? names : [];
    }, function (err) {
      warn('caches.keys() failed', err);
      return [];
    });
  }

  // The hrefs of L not in its current cache, or null if the list is unknown.
  function missingOf(L) {
    if (!L.hrefs) return Promise.resolve(null);
    if (!canMatch()) return Promise.resolve(L.hrefs.slice());
    return Promise.all(L.hrefs.map(function (href) {
      return window.caches.match(href, { cacheName: L.cacheName }).then(function (hit) {
        return hit ? null : href;
      }, function () { return href; });
    })).then(function (list) {
      return list.filter(function (href) { return href !== null; });
    });
  }

  function olderPattern(L) {
    return new RegExp('^arabyo-content-level-' + L.level + '-v\\d+$');
  }

  // Writes the ready entry when allowed and returns readyDay.
  function settleReady(allComplete, versions, t) {
    try {
      if (!allComplete || !canWrite(t)) return null;
      var entry = null;
      var text = window.localStorage.getItem(READY_KEY);
      if (text) {
        try {
          var e = JSON.parse(text);
          if (e && typeof e.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.day) &&
              typeof e.versions === 'string') {
            entry = e;
          }
        } catch (err) {
          entry = null;
        }
      }
      if (!entry || entry.versions !== versions) {
        entry = { day: todayKey(), versions: versions };
        window.localStorage.setItem(READY_KEY, JSON.stringify(entry));
      }
      return canWrite(t) ? entry.day : null;
    } catch (err) {
      warn('could not read or store the ready day', err);
      return null;
    }
  }

  function status() {
    var t = snapshot();
    var failed = { ok: false, levels: [], allComplete: false, readyDay: null };
    return safe(function () {
      if (typeof fetch !== 'function') return failed;
      return loadList().then(function (list) {
        return Promise.all([readAll(list.levels), cacheKeys()]).then(function (got) {
          var levels = got[0];
          var keys = got[1];
          return Promise.all(levels.map(function (L) {
            return missingOf(L).then(function (missing) {
              var older = olderPattern(L);
              var hasOlder = keys.some(function (name) {
                return name !== L.cacheName && older.test(name);
              });
              var hasCurrent = L.hrefs ? missing.length < L.hrefs.length :
                keys.indexOf(L.cacheName) !== -1;
              return {
                level: L.level,
                contentVersion: L.contentVersion,
                total: L.hrefs ? L.hrefs.length : null,
                missing: missing ? missing.length : null,
                complete: missing !== null && missing.length === 0,
                hasStored: hasCurrent || hasOlder
              };
            });
          })).then(function (rows) {
            var allComplete = list.ok && rows.length > 0 && rows.every(function (r) { return r.complete; });
            return {
              ok: list.ok,
              levels: rows,
              allComplete: allComplete,
              readyDay: settleReady(allComplete, versionsOf(levels), t)
            };
          });
        });
      });
    }, failed);
  }

  function missingSize() {
    var failed = { files: 0, bytes: 0, known: false };
    return safe(function () {
      if (typeof fetch !== 'function') return failed;
      return loadList().then(function (list) {
        return readAll(list.levels).then(function (levels) {
          var known = list.ok && canMatch() && !isOffline();
          return Promise.all(levels.map(missingOf)).then(function (lists) {
            var jobs = [];
            lists.forEach(function (missing, i) {
              if (missing === null) { known = false; return; }
              missing.forEach(function (href) {
                jobs.push(href + '?v=' + levels[i].contentVersion);
              });
            });
            var result = { files: jobs.length, bytes: 0, known: known };
            if (!known) return result;
            var next = 0;
            function worker() {
              if (next >= jobs.length) return Promise.resolve();
              var url = jobs[next++];
              return fetch(url, { method: 'HEAD', cache: 'no-store' }).then(function (res) {
                var len = res && res.ok && res.headers ? res.headers.get('Content-Length') : null;
                if (typeof len === 'string' && /^\s*\d+\s*$/.test(len)) {
                  result.bytes += parseInt(len, 10);
                } else {
                  result.known = false;
                }
              }, function (err) {
                warn('HEAD failed for ' + url, err);
                result.known = false;
              }).then(worker);
            }
            var workers = [];
            for (var w = 0; w < HEAD_AT_ONCE && w < jobs.length; w++) workers.push(worker());
            return Promise.all(workers).then(function () { return result; });
          });
        });
      });
    }, failed);
  }

  // ---------- Downloads (the only place that calls caches.open) ----------

  // Resolves true when L is complete. Stops before its next file once a
  // delete has started since the run was requested (cancelCount).
  function downloadLevel(L, cancelCount, onFile) {
    function stopped() { return deleteCount !== cancelCount; }
    function tried() {
      try { onFile(); } catch (err) { warn('progress callback failed', err); }
    }
    if (!L.hrefs) {
      warn('level ' + L.level + ' skipped: file list unknown');
      return Promise.resolve(false);
    }
    if (stopped()) return Promise.resolve(false);
    return window.caches.open(L.cacheName).then(function (cache) {
      function missingIn() {
        return Promise.all(L.hrefs.map(function (href) {
          return cache.match(href).then(function (hit) { return hit ? null : href; },
            function () { return href; });
        })).then(function (list) {
          return list.filter(function (href) { return href !== null; });
        });
      }
      return missingIn().then(function (missing) {
        var first = Promise.resolve(true);
        if (missing.indexOf(L.levelHref) !== -1) {
          if (stopped()) return false;
          if (!L.levelRes) {
            warn('level ' + L.level + ' file not downloaded; the rest waits for the next run');
            tried();
            return false;
          }
          first = cache.put(L.levelHref, L.levelRes).then(function () {
            tried();
            return true;
          }, function (err) {
            warn('could not store ' + L.levelHref + '; the rest of level ' + L.level + ' waits for the next run', err);
            tried();
            return false;
          });
        }
        return first.then(function (ok) {
          if (!ok) return false;
          var rest = missing.filter(function (href) { return href !== L.levelHref; });
          var halted = false;
          // One file at a time, so a slow device is not flooded with requests.
          return rest.reduce(function (chain, href) {
            return chain.then(function () {
              if (halted || stopped()) { halted = true; return; }
              return fetch(href + '?v=' + L.contentVersion, { cache: 'no-store' })
                .then(function (res) {
                  if (res.ok) return cache.put(href, res);
                  warn('HTTP ' + res.status + ' for ' + href);
                })
                .then(null, function (err) { warn('could not store ' + href, err); })
                .then(tried);
            });
          }, Promise.resolve()).then(function () {
            if (halted) return false;
            return missingIn().then(function (still) {
              if (still.length > 0) {
                warn('level ' + L.level + ': ' + still.length + ' file(s) still missing; will resume next time');
                return false;
              }
              return deleteOlder(L).then(function () { return true; });
            });
          });
        });
      });
    }).then(null, function (err) {
      warn('level ' + L.level + ' download stopped', err);
      return false;
    });
  }

  function deleteOlder(L) {
    var older = olderPattern(L);
    return window.caches.keys().then(function (names) {
      return Promise.all(names
        .filter(function (name) { return older.test(name) && name !== L.cacheName; })
        .map(function (name) { return window.caches.delete(name); }));
    }).then(null, function (err) { warn('could not delete older caches of level ' + L.level, err); });
  }

  // Downloads levels one after another; a failing level never stops the next.
  function downloadLevels(levels, cancelCount, onFile) {
    var results = [];
    return levels.reduce(function (chain, L) {
      return chain.then(function () {
        return downloadLevel(L, cancelCount, onFile).then(function (ok) { results.push(ok); });
      });
    }, Promise.resolve()).then(function () { return results; });
  }

  function canDownload() {
    return hasCaches() && typeof window.caches.open === 'function' && typeof fetch === 'function';
  }

  function downloadAll(onProgress) {
    var cancelCount = deleteCount;
    var notDone = { complete: false, offline: false };
    return safe(function () {
      return enqueue(function () {
        var t = snapshot();
        if (isOffline()) return { complete: false, offline: true };
        if (!canDownload() || deleteCount !== cancelCount) return notDone;
        return loadList().then(function (list) {
          if (!list.ok) return notDone;
          return readAll(list.levels).then(function (levels) {
            return Promise.all(levels.map(missingOf)).then(function (lists) {
              var total = 0;
              lists.forEach(function (m) { if (m) total += m.length; });
              var done = 0;
              return downloadLevels(levels, cancelCount, function () {
                done++;
                if (done > total) total = done;
                if (typeof onProgress === 'function') onProgress(done, total);
              }).then(function (results) {
                var complete = levels.length > 0 && results.length === levels.length &&
                  results.every(Boolean);
                settleReady(complete, versionsOf(levels), t);
                return { complete: complete, offline: false };
              });
            });
          });
        });
      });
    }, notDone);
  }

  // Level 0, then each child's current level and the next one, in
  // levels.json order. If progress cannot be read, level 0 only.
  function chooseLevels(levels) {
    var numbers = levels.map(function (L) { return L.level; });
    var wanted = { 0: true };
    try {
      var P = window.ArabyoProgress;
      if (!P) throw new Error('ArabyoProgress is missing');
      var idsByLevel = {};
      numbers.forEach(function (n) { idsByLevel[n] = []; });
      var more = {};
      P.listChildren().forEach(function (child) {
        var s = P.childSummary(null, child.id, idsByLevel, new Date());
        if (!s) return;
        var i = numbers.indexOf(s.currentLevel);
        if (i === -1) return;
        more[numbers[i]] = true;
        if (i + 1 < numbers.length) more[numbers[i + 1]] = true;
      });
      Object.keys(more).forEach(function (n) { wanted[n] = true; });
    } catch (err) {
      warn('could not read the children; downloading level 0 only', err);
    }
    return levels.filter(function (L) { return wanted[L.level] === true; });
  }

  function downloadOnLoad() {
    if (!canDownload()) return;
    requestPersistence();
    if (isOffline()) return;
    var cancelCount = deleteCount;
    safe(function () {
      return enqueue(function () {
        var t = snapshot();
        if (deleteCount !== cancelCount) return;
        return loadList().then(function (list) {
          if (!list.ok) return;
          var chosen = chooseLevels(list.levels);
          return readAll(chosen).then(function (levels) {
            return downloadLevels(levels, cancelCount, function () {}).then(function (results) {
              // The ready day only when this run covered every level.
              if (levels.length === list.levels.length && levels.length > 0) {
                settleReady(results.every(Boolean), versionsOf(levels), t);
              }
            });
          });
        });
      });
    }, undefined);
  }

  // Deletes one cache; a throw, a rejection or a false result counts as a
  // failure.
  function deleteCache(name) {
    return Promise.resolve().then(function () {
      return window.caches.delete(name);
    }).then(function (done) {
      if (done === false) {
        warn('could not delete ' + name);
        return false;
      }
      return true;
    }, function (err) {
      warn('could not delete ' + name, err);
      return false;
    });
  }

  // Deletes every content cache. Unlike cacheKeys(), a missing or failing
  // caches.keys() is a failure here, so deleteAll never says true by mistake.
  function deleteContentCaches() {
    return Promise.resolve().then(function () {
      if (!hasCaches() || typeof window.caches.keys !== 'function' ||
          typeof window.caches.delete !== 'function') {
        throw new Error('caches.keys() or caches.delete() is missing');
      }
      return window.caches.keys();
    }).then(function (names) {
      if (!Array.isArray(names)) throw new Error('caches.keys() gave no list');
      return Promise.all(names
        .filter(function (name) { return typeof name === 'string' && name.indexOf(CONTENT_PREFIX) === 0; })
        .map(deleteCache));
    }).then(function (results) {
      return results.every(function (r) { return r === true; });
    }, function (err) {
      warn('could not list the caches', err);
      return false;
    });
  }

  function removeReady() {
    try {
      window.localStorage.removeItem(READY_KEY);
      return true;
    } catch (err) {
      warn('could not remove the ready day', err);
      return false;
    }
  }

  function deleteAll() {
    deleteCount++;
    var finished = false;
    function finish() {
      if (!finished) {
        finished = true;
        deleteDone++;
      }
    }
    var job;
    try {
      // finish() runs inside the job, before the next queued run starts;
      // the calls below are a fallback if the job itself broke.
      job = enqueue(function () {
        return Promise.resolve().then(deleteContentCaches).then(null, function () {
          return false;
        }).then(function (cachesOk) {
          var readyOk = removeReady();
          return cachesOk === true && readyOk;
        }).then(function (r) {
          finish();
          return r;
        }, function (err) {
          finish();
          throw err;
        });
      });
    } catch (err) {
      job = Promise.reject(err);
    }
    return Promise.resolve(job).then(function (r) {
      finish();
      return r === true;
    }, function (err) {
      finish();
      // Still try to remove the ready entry if the job itself broke.
      removeReady();
      warn('delete failed', err);
      return false;
    });
  }

  window.ArabyoContent = {
    status: status,
    missingSize: missingSize,
    downloadAll: downloadAll,
    deleteAll: deleteAll
  };

  window.addEventListener('load', function () {
    try {
      downloadOnLoad();
    } catch (err) {
      warn('download on load failed', err);
    }
  });
})();
