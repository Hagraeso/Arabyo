// Arabyo: mastery and review rules, and the child's saved progress.
//
// Every number (how many correct answers master a word, the review days, the
// round size and so on) comes from the "rules" object in content/levels.json,
// so the curriculum numbers can be tuned without changing this code.
//
// Progress is kept in window.localStorage under the key 'arabyo-progress', on
// this device only. Nothing is ever sent off the device and nothing here is
// shown to the child. The record holds only word ids, counts and day keys:
//
//   { "version": 1, "activeChild": "child-1",
//     "children": { "child-1": { "levels": { "0": {
//       "items": { "<id>": { firstSeenDay, correct, correctDays,
//                            masteredDay, reviewIndex, dueDay } },
//       "completedDay": null } } } } }
//
// Loading this file only defines window.ArabyoProgress. The stored record is
// read on the first call that needs it and written only by recordAnswer.
// Storage is written only if it was read successfully first (no record yet,
// or a version 1 record). If storage is missing, cannot be read, or holds
// text that cannot be parsed or has an unknown version, it is never written
// this session and progress is kept in memory. If a write fails, progress is
// kept in memory too. Problems are logged with console.warn only.
(function () {
  'use strict';

  var STORAGE_KEY = 'arabyo-progress';
  var RECORD_VERSION = 1;
  var DEFAULT_CHILD = 'child-1';

  var COUNT_FIELDS = [
    'masteryCorrect', 'masteryDays', 'roundSize',
    'newPerRound', 'newPerRoundAtStart', 'startUntilSeen'
  ];

  function warn(msg, err) {
    console.warn('Arabyo progress: ' + msg, err === undefined ? '' : err);
  }

  // ---------- Rules ----------

  function isPositiveInt(n) {
    return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n > 0;
  }

  // Returns obj if it is a valid rules object, otherwise null.
  function validateRules(obj) {
    if (!obj || typeof obj !== 'object') return null;
    for (var i = 0; i < COUNT_FIELDS.length; i++) {
      if (!isPositiveInt(obj[COUNT_FIELDS[i]])) return null;
    }
    if (obj.newPerRound > obj.roundSize) return null;
    if (obj.newPerRoundAtStart > obj.roundSize) return null;
    var share = obj.levelCompleteShare;
    if (typeof share !== 'number' || !isFinite(share) || share <= 0 || share > 1) return null;
    var days = obj.reviewDays;
    if (!Array.isArray(days) || days.length === 0) return null;
    for (var j = 0; j < days.length; j++) {
      if (!isPositiveInt(days[j])) return null;
      if (j > 0 && days[j] <= days[j - 1]) return null;
    }
    return obj;
  }

  // Resolves to the validated rules from content/levels.json, or rejects.
  function loadRules() {
    try {
      var url = new URL('content/levels.json', document.baseURI).href;
      return fetch(url)
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
          return res.json();
        })
        .then(function (data) {
          var rules = validateRules(data && data.rules);
          if (!rules) throw new Error('rules missing or invalid in levels.json');
          return rules;
        });
    } catch (err) {
      return Promise.reject(err);
    }
  }

  // ---------- Days ----------

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function isValidDate(d) {
    return Object.prototype.toString.call(d) === '[object Date]' && !isNaN(d.getTime());
  }

  function nowOrToday(now) {
    return isValidDate(now) ? now : new Date();
  }

  // The device's local calendar day of date as 'YYYY-MM-DD'.
  function dayKey(date) {
    var d = nowOrToday(date);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  // The day key n calendar days after key. Uses local noon, so a
  // daylight-saving change never moves the result to another day.
  function addDays(key, n) {
    var parts = key.split('-');
    return dayKey(new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + n, 12));
  }

  // ---------- Storage ----------

  var store = null;        // the record in memory, or null before the first answer
  var loaded = false;      // storage has been read once
  var keepStored = false;  // storage could not be read, or holds unreadable or
                           // unknown data: never write to it this session
  var canWrite = false;    // storage was read successfully: no record yet, or version 1
  var writeWarned = false;

  function isPlainObject(o) {
    return !!o && typeof o === 'object' && !Array.isArray(o);
  }

  function looksValid(rec) {
    return isPlainObject(rec) && rec.version === RECORD_VERSION &&
      typeof rec.activeChild === 'string' && rec.activeChild &&
      isPlainObject(rec.children);
  }

  // Storage is never written this session; progress stays in memory.
  function protect(msg, err) {
    keepStored = true;
    canWrite = false;
    warn(msg + '; it is left untouched and progress is kept for this session only', err);
  }

  function load() {
    if (loaded) return;
    loaded = true;
    var ls;
    try {
      ls = window.localStorage;
    } catch (err) {
      protect('localStorage could not be opened', err);
      return;
    }
    if (!ls) {
      protect('localStorage is not available');
      return;
    }
    var text;
    try {
      text = ls.getItem(STORAGE_KEY);
    } catch (err) {
      protect('could not read saved progress', err);
      return;
    }
    if (text === null) {
      canWrite = true;
      return;
    }
    if (typeof text !== 'string') {
      protect('saved progress cannot be read');
      return;
    }
    var rec;
    try {
      rec = JSON.parse(text);
    } catch (err) {
      protect('saved progress cannot be read', err);
      return;
    }
    if (!looksValid(rec)) {
      protect('saved progress has an unknown version or shape');
      return;
    }
    store = rec;
    canWrite = true;
  }

  function save() {
    if (keepStored || !canWrite || !store) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (err) {
      if (!writeWarned) {
        writeWarned = true;
        warn('could not save progress; progress is kept for this session only', err);
      }
    }
  }

  function newRecord() {
    var rec = { version: RECORD_VERSION, activeChild: DEFAULT_CHILD, children: {} };
    rec.children[DEFAULT_CHILD] = { levels: {} };
    return rec;
  }

  function activeChildId() {
    load();
    return store ? store.activeChild : DEFAULT_CHILD;
  }

  // The level's record, or null. With create, missing parts are made.
  function levelRecord(level, create) {
    load();
    if (!store) {
      if (!create) return null;
      store = newRecord();
    }
    var childId = store.activeChild;
    var child = store.children[childId];
    if (!isPlainObject(child) || !isPlainObject(child.levels)) {
      if (!create) return null;
      child = { levels: {} };
      store.children[childId] = child;
    }
    var key = String(level);
    var lvl = child.levels[key];
    if (!isPlainObject(lvl) || !isPlainObject(lvl.items)) {
      if (!create) return null;
      lvl = { items: {}, completedDay: null };
      child.levels[key] = lvl;
    }
    if (lvl.completedDay === undefined) lvl.completedDay = null;
    return lvl;
  }

  function rawItem(level, id) {
    var lvl = levelRecord(level, false);
    if (!lvl) return null;
    var it = lvl.items[id];
    return isPlainObject(it) ? it : null;
  }

  function copyItem(it) {
    if (!it) return null;
    return {
      firstSeenDay: it.firstSeenDay,
      correct: it.correct,
      correctDays: Array.isArray(it.correctDays) ? it.correctDays.slice() : [],
      masteredDay: it.masteredDay,
      reviewIndex: it.reviewIndex,
      dueDay: it.dueDay
    };
  }

  // A copy of the item's saved record, or null if the word is not yet seen.
  function itemState(level, id) {
    return copyItem(rawItem(level, id));
  }

  function isMastered(rules, record) {
    return !!record && record.masteredDay !== null && record.masteredDay !== undefined;
  }

  function levelSummary(rules, level, ids) {
    var list = Array.isArray(ids) ? ids : [];
    var seen = 0;
    var mastered = 0;
    for (var i = 0; i < list.length; i++) {
      var it = rawItem(level, list[i]);
      if (it) {
        seen++;
        if (isMastered(rules, it)) mastered++;
      }
    }
    var total = list.length;
    var complete = !!validateRules(rules) && total > 0 &&
      mastered / total >= rules.levelCompleteShare;
    return { total: total, seen: seen, mastered: mastered, complete: complete };
  }

  // ---------- Answers ----------

  // Records one answer to item id of level and saves. Only the first tap of a
  // question counts: firstTapCorrect is true if it was right. ids (optional)
  // are all the level's item ids; when given, the level's completedDay is set
  // once enough words are mastered. Returns a copy of the item's record.
  function recordAnswer(rules, level, id, firstTapCorrect, now, ids) {
    if (!validateRules(rules)) {
      warn('recordAnswer called without valid rules');
      return null;
    }
    var today = dayKey(now);
    var lvl = levelRecord(level, true);
    var it = lvl.items[id];
    if (!isPlainObject(it)) {
      it = {
        firstSeenDay: today,
        correct: 0,
        correctDays: [],
        masteredDay: null,
        reviewIndex: 0,
        dueDay: today
      };
      lvl.items[id] = it;
    }
    if (typeof it.correct !== 'number') it.correct = 0;
    if (!Array.isArray(it.correctDays)) it.correctDays = [];
    if (it.masteredDay === undefined) it.masteredDay = null;
    if (typeof it.reviewIndex !== 'number') it.reviewIndex = 0;
    if (typeof it.dueDay !== 'string') it.dueDay = today;

    var last = rules.reviewDays.length - 1;

    if (firstTapCorrect) {
      it.correct += 1;
      if (it.correctDays.indexOf(today) === -1) it.correctDays.push(today);
      if (!isMastered(rules, it)) {
        if (it.correct >= rules.masteryCorrect && it.correctDays.length >= rules.masteryDays) {
          it.masteredDay = today;
          it.dueDay = addDays(today, rules.reviewDays[0]);
          it.reviewIndex = 1;
        } else {
          it.dueDay = addDays(today, 1);
        }
      } else if (it.dueDay <= today) {
        it.dueDay = addDays(today, rules.reviewDays[Math.min(it.reviewIndex, last)]);
        it.reviewIndex = Math.min(it.reviewIndex + 1, last);
      }
      // A mastered word answered before it is due: no dates change.
    } else {
      it.dueDay = today;
      if (isMastered(rules, it)) it.reviewIndex = 0;
    }

    if (Array.isArray(ids) && ids.length > 0 && lvl.completedDay === null) {
      if (levelSummary(rules, level, ids).complete) lvl.completedDay = today;
    }

    save();
    return copyItem(it);
  }

  // ---------- Rounds ----------

  // Plans one round from the level's item ids in teaching order. Saves
  // nothing. Returns { newIds, reviewIds }.
  function planRound(rules, level, ids, now) {
    if (!validateRules(rules)) {
      warn('planRound called without valid rules');
      return { newIds: [], reviewIds: [] };
    }
    var list = Array.isArray(ids) ? ids : [];
    var today = dayKey(now);
    var seen = [];
    var unseen = [];
    var used = {};
    for (var i = 0; i < list.length; i++) {
      var id = list[i];
      if (used[id]) continue; // an id given twice counts once
      used[id] = true;
      var it = rawItem(level, id);
      if (it) seen.push({ id: id, order: i, item: it });
      else unseen.push(id);
    }

    if (seen.length < rules.startUntilSeen && unseen.length >= rules.newPerRoundAtStart) {
      return { newIds: unseen.slice(0, rules.newPerRoundAtStart), reviewIds: [] };
    }

    var newIds = unseen.slice(0, Math.min(rules.newPerRound, unseen.length));
    var room = rules.roundSize - newIds.length;

    function dueOf(e) {
      return typeof e.item.dueDay === 'string' ? e.item.dueDay : today;
    }

    var due = [];
    var other = [];
    seen.forEach(function (e) {
      if (dueOf(e) <= today) due.push(e); else other.push(e);
    });
    due.sort(function (a, b) {
      if (dueOf(a) !== dueOf(b)) return dueOf(a) < dueOf(b) ? -1 : 1;
      return a.order - b.order;
    });
    other.sort(function (a, b) {
      var ma = isMastered(rules, a.item) ? 1 : 0;
      var mb = isMastered(rules, b.item) ? 1 : 0;
      if (ma !== mb) return ma - mb;
      if (dueOf(a) !== dueOf(b)) return dueOf(a) < dueOf(b) ? -1 : 1;
      return a.order - b.order;
    });

    var reviewIds = due.concat(other).slice(0, Math.max(room, 0)).map(function (e) {
      return e.id;
    });
    return { newIds: newIds, reviewIds: reviewIds };
  }

  window.ArabyoProgress = {
    loadRules: loadRules,
    validateRules: validateRules,
    dayKey: dayKey,
    recordAnswer: recordAnswer,
    planRound: planRound,
    itemState: itemState,
    isMastered: isMastered,
    levelSummary: levelSummary,
    activeChildId: activeChildId
  };
})();
