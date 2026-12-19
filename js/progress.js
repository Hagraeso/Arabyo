// Arabyo: mastery and review rules, and the children's saved progress.
//
// Every number (how many correct answers master a word, the review days, the
// round size and so on) comes from the "rules" object in content/levels.json,
// so the curriculum numbers can be tuned without changing this code.
//
// Progress is kept in window.localStorage under the key 'arabyo-progress', on
// this device only. Nothing is ever sent off the device and nothing here is
// shown to the child. The record (version 2, described in
// docs/progress-format.md) holds up to MAX_CHILDREN children:
//
//   { "version": 2, "activeChild": "child-1" or null,
//     "lastBackupDay": "YYYY-MM-DD" or null,
//     "children": { "child-1": {
//       "name": "", "animal": "cat", "createdDay": "YYYY-MM-DD",
//       "startLevel": 0, "skippedLevels": [], "playDays": ["YYYY-MM-DD"],
//       "stars": 0,
//       "levels": { "0": {
//         "items": { "<id>": { firstSeenDay, correct, correctDays,
//                              masteredDay, reviewIndex, dueDay,
//                              wrongFirst } },
//         "completedDay": null } } } } }
//
// A version 1 record (one child, levels and items only) is converted once to
// version 2 when it is read, and written back only after it is fully built.
//
// Loading this file only defines window.ArabyoProgress. The stored record is
// read on the first call that needs it and written only by the functions that
// change it. Storage is written only if it was read successfully first (no
// record yet, a version 1 or a valid version 2 record). If storage is missing,
// cannot be read, or holds text that cannot be parsed or has an unknown
// version or shape, it is never written this session and progress is kept in
// memory. If a write fails, progress is kept in memory too. Problems are
// logged with console.warn only.
(function () {
  'use strict';

  var STORAGE_KEY = 'arabyo-progress';
  var RECORD_VERSION = 2;
  var MAX_CHILDREN = 6;   // most children one device can hold
  var BACKUP_DAYS = 14;   // calendar days after which a backup is due
  var DEFAULT_CHILD = 'child-1';
  var DEFAULT_ANIMAL = 'cat';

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

  // Local noon of the day key, so a daylight-saving change never moves a
  // result to another day.
  function noonOf(key) {
    var parts = key.split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12);
  }

  // The day key n calendar days after key.
  function addDays(key, n) {
    var d = noonOf(key);
    d.setDate(d.getDate() + n);
    return dayKey(d);
  }

  // Whole calendar days from day key a to day key b.
  function daysBetween(a, b) {
    return Math.round((noonOf(b).getTime() - noonOf(a).getTime()) / 86400000);
  }

  // True for a real calendar day written as 'YYYY-MM-DD'.
  function isDayKey(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    return dayKey(noonOf(s)) === s;
  }

  // ---------- Validation ----------

  function isPlainObject(o) {
    return !!o && typeof o === 'object' && !Array.isArray(o);
  }

  function isInt(n) {
    return typeof n === 'number' && isFinite(n) && Math.floor(n) === n;
  }

  function hasOwn(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  function everyItem(list, test) {
    if (!Array.isArray(list)) return false;
    for (var i = 0; i < list.length; i++) {
      if (!test(list[i])) return false;
    }
    return true;
  }

  function isCount(n) {
    return isInt(n) && n >= 0;
  }

  // The exact field names of each part of a version 2 record. Anything with
  // an extra or a missing field is refused (a level's completedDay and an
  // item's wrongFirst may be missing).
  var RECORD_KEYS = ['activeChild', 'children', 'lastBackupDay', 'version'];
  var CHILD_KEYS = ['animal', 'createdDay', 'levels', 'name', 'playDays',
                    'skippedLevels', 'startLevel', 'stars'];
  var LEVEL_KEYS = ['completedDay', 'items'];
  var ITEM_KEYS = ['correct', 'correctDays', 'dueDay', 'firstSeenDay',
                   'masteredDay', 'reviewIndex', 'wrongFirst'];
  var ITEM_REQUIRED = ['correct', 'correctDays', 'dueDay', 'firstSeenDay',
                       'masteredDay', 'reviewIndex'];

  // True when every own key of o is in allowed and every key in required is
  // present.
  function hasKeys(o, allowed, required) {
    for (var k in o) {
      if (hasOwn(o, k) && allowed.indexOf(k) === -1) return false;
    }
    for (var i = 0; i < required.length; i++) {
      if (!hasOwn(o, required[i])) return false;
    }
    return true;
  }

  // An item record holds only the version 1 fields plus wrongFirst.
  function itemKeysOk(it) {
    return isPlainObject(it) && hasKeys(it, ITEM_KEYS, []);
  }

  // A full item record as written by recordAnswer. wrongFirst may be missing
  // (it counts as 0, as for items converted from version 1).
  function validItem(it) {
    return isPlainObject(it) &&
      hasKeys(it, ITEM_KEYS, ITEM_REQUIRED) &&
      isDayKey(it.firstSeenDay) &&
      isCount(it.correct) &&
      everyItem(it.correctDays, isDayKey) &&
      (it.masteredDay === null || isDayKey(it.masteredDay)) &&
      isCount(it.reviewIndex) &&
      isDayKey(it.dueDay) &&
      (it.wrongFirst === undefined || isCount(it.wrongFirst));
  }

  // Each level: a plain object with only "items" and "completedDay"
  // (completedDay may be missing), a plain "items" object whose entries hold
  // only item fields, and a completedDay that is null, missing or a day key.
  // With strict (used for backup files) every item must also pass validItem.
  function validLevels(levels, strict) {
    if (!isPlainObject(levels)) return false;
    for (var key in levels) {
      if (!hasOwn(levels, key)) continue;
      var lvl = levels[key];
      if (!isPlainObject(lvl) || !hasKeys(lvl, LEVEL_KEYS, ['items']) ||
          !isPlainObject(lvl.items)) return false;
      if (lvl.completedDay !== undefined && lvl.completedDay !== null &&
          !isDayKey(lvl.completedDay)) return false;
      for (var id in lvl.items) {
        if (!hasOwn(lvl.items, id)) continue;
        if (strict ? !validItem(lvl.items[id]) : !itemKeysOk(lvl.items[id])) return false;
      }
    }
    return true;
  }

  // A child has exactly the CHILD_KEYS fields, and its name is a string
  // already trimmed at both ends. strict (used for backup files) also
  // requires every item to be valid and every skippedLevels entry to be 0 or
  // more. The record already stored on the device is checked without strict.
  function validChild(c, strict) {
    return isPlainObject(c) &&
      hasKeys(c, CHILD_KEYS, CHILD_KEYS) &&
      typeof c.name === 'string' && c.name === c.name.trim() &&
      typeof c.animal === 'string' && c.animal.length > 0 &&
      isDayKey(c.createdDay) &&
      isCount(c.startLevel) &&
      everyItem(c.skippedLevels, strict ? isCount : isInt) &&
      everyItem(c.playDays, isDayKey) &&
      isCount(c.stars) &&
      validLevels(c.levels, strict);
  }

  // A record has exactly the RECORD_KEYS fields, at most MAX_CHILDREN
  // children, each valid, and no two children with the same animal.
  function validRecord(r, strict) {
    if (!isPlainObject(r) || !hasKeys(r, RECORD_KEYS, RECORD_KEYS)) return false;
    if (r.version !== RECORD_VERSION) return false;
    if (!isPlainObject(r.children)) return false;
    if (r.activeChild !== null &&
        !(typeof r.activeChild === 'string' && hasOwn(r.children, r.activeChild))) return false;
    if (r.lastBackupDay !== null && !isDayKey(r.lastBackupDay)) return false;
    var ids = Object.keys(r.children);
    if (ids.length > MAX_CHILDREN) return false;
    var animals = {};
    for (var i = 0; i < ids.length; i++) {
      var c = r.children[ids[i]];
      if (!validChild(c, strict)) return false;
      if (hasOwn(animals, c.animal)) return false;
      animals[c.animal] = true;
    }
    return true;
  }

  // A version 1 record as written by the earlier code: one child, the active
  // one, holding only its levels.
  function validV1(r) {
    if (!isPlainObject(r) || r.version !== 1) return false;
    if (typeof r.activeChild !== 'string' || !r.activeChild) return false;
    if (!isPlainObject(r.children)) return false;
    var ids = Object.keys(r.children);
    if (ids.length !== 1 || ids[0] !== r.activeChild) return false;
    var child = r.children[r.activeChild];
    return isPlainObject(child) && validLevels(child.levels);
  }

  function deepCopy(o) {
    return JSON.parse(JSON.stringify(o));
  }

  // Builds the version 2 record for a valid version 1 record. today is the
  // day key used when the child has no saved days at all.
  function migrateV1(old, today) {
    var id = old.activeChild;
    var levels = deepCopy(old.children[id].levels);
    var days = {};
    Object.keys(levels).forEach(function (key) {
      var items = levels[key].items;
      Object.keys(items).forEach(function (itemId) {
        var it = items[itemId];
        if (isDayKey(it.firstSeenDay)) days[it.firstSeenDay] = true;
        if (Array.isArray(it.correctDays)) {
          it.correctDays.forEach(function (d) {
            if (isDayKey(d)) days[d] = true;
          });
        }
      });
    });
    var playDays = Object.keys(days).sort();
    var rec = { version: RECORD_VERSION, activeChild: id, lastBackupDay: null, children: {} };
    rec.children[id] = {
      name: '',
      animal: DEFAULT_ANIMAL,
      createdDay: playDays.length > 0 ? playDays[0] : today,
      startLevel: 0,
      skippedLevels: [],
      playDays: playDays,
      stars: 0,
      levels: levels
    };
    return rec;
  }

  // ---------- Storage ----------

  var store = null;        // the record in memory, or null before the first write
  var loaded = false;      // storage has been read once
  var keepStored = false;  // storage could not be read, or holds unreadable or
                           // unknown data: never write to it this session
  var canWrite = false;    // storage was read successfully
  var writeWarned = false;

  // Storage is never written this session; progress stays in memory.
  function protect(msg, err) {
    keepStored = true;
    canWrite = false;
    warn(msg + '; it is left untouched and progress is kept for this session only', err);
  }

  function load(now) {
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
    if (validRecord(rec)) {
      store = rec;
      canWrite = true;
      return;
    }
    if (validV1(rec)) {
      var built;
      try {
        built = migrateV1(rec, dayKey(now));
      } catch (err) {
        protect('saved version 1 progress could not be converted', err);
        return;
      }
      if (!validRecord(built)) {
        protect('saved version 1 progress could not be converted');
        return;
      }
      store = built;
      canWrite = true;
      save();
      return;
    }
    protect('saved progress has an unknown version or shape');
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

  function emptyRecord() {
    return { version: RECORD_VERSION, activeChild: null, lastBackupDay: null, children: {} };
  }

  // The record in memory, made empty if there is none yet.
  function ensureStore(now) {
    load(now);
    if (!store) store = emptyRecord();
    return store;
  }

  function newChild(name, animal, today) {
    return {
      name: name,
      animal: animal,
      createdDay: today,
      startLevel: 0,
      skippedLevels: [],
      playDays: [],
      stars: 0,
      levels: {}
    };
  }

  function getChild(id) {
    load();
    if (!store || typeof id !== 'string' || !hasOwn(store.children, id)) return null;
    return store.children[id];
  }

  function animalUsed(animal, exceptId) {
    if (!store) return false;
    for (var id in store.children) {
      if (hasOwn(store.children, id) && id !== exceptId &&
          store.children[id].animal === animal) return true;
    }
    return false;
  }

  function cleanName(name) {
    return typeof name === 'string' ? name.trim() : '';
  }

  // The id of the child that answers apply to: the active child; else the
  // only child, made active; else, only when write is true and there is no
  // child at all, a new 'child-1' with animal 'cat', made active. With
  // several children and none active nothing is chosen. Returns the id or
  // null. With write false nothing is created or changed.
  function currentChildId(write, now) {
    load(now);
    if (!store) {
      if (!write) return null;
      store = emptyRecord();
    }
    if (store.activeChild !== null && hasOwn(store.children, store.activeChild)) {
      return store.activeChild;
    }
    var ids = Object.keys(store.children);
    if (ids.length === 1) {
      if (write) store.activeChild = ids[0];
      return ids[0];
    }
    if (!write || ids.length > 0) return null;
    store.children[DEFAULT_CHILD] = newChild('', DEFAULT_ANIMAL, dayKey(now));
    store.activeChild = DEFAULT_CHILD;
    return DEFAULT_CHILD;
  }

  function activeChildId() {
    var id = currentChildId(false);
    if (id !== null) return id;
    return (store && Object.keys(store.children).length > 0) ? null : DEFAULT_CHILD;
  }

  // The level's record of the current child, or null. With create, missing
  // parts are made.
  function levelRecord(level, create, now) {
    var childId = currentChildId(create, now);
    if (childId === null) return null;
    var child = store.children[childId];
    var key = String(level);
    var lvl = child.levels[key];
    if (!isPlainObject(lvl) || !isPlainObject(lvl.items)) {
      if (!create) return null;
      lvl = { items: {}, completedDay: null };
      child.levels[key] = lvl;
    }
    if (create && lvl.completedDay === undefined) lvl.completedDay = null;
    return lvl;
  }

  function rawItem(level, id) {
    var lvl = levelRecord(level, false);
    if (!lvl) return null;
    var it = lvl.items[id];
    return isPlainObject(it) ? it : null;
  }

  function wrongOf(it) {
    return isInt(it.wrongFirst) && it.wrongFirst > 0 ? it.wrongFirst : 0;
  }

  function copyItem(it) {
    if (!it) return null;
    return {
      firstSeenDay: it.firstSeenDay,
      correct: it.correct,
      correctDays: Array.isArray(it.correctDays) ? it.correctDays.slice() : [],
      masteredDay: it.masteredDay,
      reviewIndex: it.reviewIndex,
      dueDay: it.dueDay,
      wrongFirst: wrongOf(it)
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

  // Records one answer to item id of level for the current child and saves.
  // Only the first tap of a question counts: firstTapCorrect is true if it was
  // right; a wrong first tap also adds 1 to wrongFirst, which never goes down.
  // ids (optional) are all the level's item ids; when given, the level's
  // completedDay is set once enough words are mastered. Returns a copy of the
  // item's record.
  function recordAnswer(rules, level, id, firstTapCorrect, now, ids) {
    load(now);
    if (!validateRules(rules)) {
      warn('recordAnswer called without valid rules');
      return null;
    }
    var today = dayKey(now);
    var lvl = levelRecord(level, true, now);
    if (!lvl) {
      warn('several children and none active; answer not recorded');
      return null;
    }
    var it = lvl.items[id];
    if (!isPlainObject(it)) {
      it = {
        firstSeenDay: today,
        correct: 0,
        correctDays: [],
        masteredDay: null,
        reviewIndex: 0,
        dueDay: today,
        wrongFirst: 0
      };
      lvl.items[id] = it;
    }
    if (typeof it.correct !== 'number') it.correct = 0;
    if (!Array.isArray(it.correctDays)) it.correctDays = [];
    if (it.masteredDay === undefined) it.masteredDay = null;
    if (typeof it.reviewIndex !== 'number') it.reviewIndex = 0;
    if (typeof it.dueDay !== 'string') it.dueDay = today;
    it.wrongFirst = wrongOf(it);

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
      it.wrongFirst += 1;
      it.dueDay = today;
      if (isMastered(rules, it)) it.reviewIndex = 0;
    }

    if (Array.isArray(ids) && ids.length > 0 && lvl.completedDay === null) {
      if (levelSummary(rules, level, ids).complete) lvl.completedDay = today;
    }

    save();
    return copyItem(it);
  }

  // ---------- Children ----------

  // [{ id, name, animal }] for every child, in the order they were added.
  function listChildren() {
    load();
    if (!store) return [];
    return Object.keys(store.children).map(function (id) {
      var c = store.children[id];
      return { id: id, name: c.name, animal: c.animal };
    });
  }

  // Adds a child. Returns the new id 'child-N' (smallest unused N), or null
  // when the animal is missing or used by another child, or MAX_CHILDREN
  // children already exist. The active child does not change.
  function addChild(name, animal, now) {
    load(now);
    if (typeof animal !== 'string' || !animal) return null;
    if (store && Object.keys(store.children).length >= MAX_CHILDREN) return null;
    if (animalUsed(animal, null)) return null;
    ensureStore(now);
    var n = 1;
    while (hasOwn(store.children, 'child-' + n)) n++;
    var id = 'child-' + n;
    store.children[id] = newChild(cleanName(name), animal, dayKey(now));
    save();
    return id;
  }

  function renameChild(id, name) {
    var c = getChild(id);
    if (!c) return false;
    c.name = cleanName(name);
    save();
    return true;
  }

  // Returns false when the child is missing or another child uses the animal.
  function setAnimal(id, animal) {
    var c = getChild(id);
    if (!c || typeof animal !== 'string' || !animal) return false;
    if (animalUsed(animal, id)) return false;
    c.animal = animal;
    save();
    return true;
  }

  // Deletes the child only when typedName, trimmed at both ends, equals the
  // stored name trimmed at both ends. Returns true when deleted.
  function deleteChild(id, typedName) {
    var c = getChild(id);
    if (!c || typeof typedName !== 'string') return false;
    if (typedName.trim() !== cleanName(c.name)) return false;
    delete store.children[id];
    if (store.activeChild === id) store.activeChild = null;
    save();
    return true;
  }

  function setActiveChild(id) {
    if (!getChild(id)) return false;
    store.activeChild = id;
    save();
    return true;
  }

  // One star for the current child, and today in its playDays.
  function recordStar(now) {
    var childId = currentChildId(true, now);
    if (childId === null) {
      warn('several children and none active; star not recorded');
      return false;
    }
    var c = store.children[childId];
    var today = dayKey(now);
    c.stars += 1;
    if (c.playDays.indexOf(today) === -1) c.playDays.push(today);
    save();
    return true;
  }

  function levelNumber(x) {
    if (isPlainObject(x)) x = x.level;
    return isInt(x) && x >= 0 ? x : null;
  }

  function isCompleted(child, level) {
    var lvl = child.levels[String(level)];
    return isPlainObject(lvl) && isDayKey(lvl.completedDay);
  }

  // Sets the level the child starts at. allLevels are level numbers (or
  // entries of levels.json with a "level" field). Moving forward adds every
  // level below the new one that is not completed to skippedLevels; moving
  // back only changes startLevel, and nothing is removed or erased.
  function setStartLevel(id, level, allLevels) {
    var c = getChild(id);
    if (!c || !isInt(level) || level < 0) return false;
    if (level > c.startLevel && Array.isArray(allLevels)) {
      allLevels.forEach(function (x) {
        var n = levelNumber(x);
        if (n === null || n >= level) return;
        if (isCompleted(c, n) || c.skippedLevels.indexOf(n) !== -1) return;
        c.skippedLevels.push(n);
      });
      c.skippedLevels.sort(function (a, b) { return a - b; });
    }
    c.startLevel = level;
    save();
    return true;
  }

  function uniquePush(list, seen, id) {
    if (seen[id]) return;
    seen[id] = true;
    list.push(id);
  }

  // A summary of the child for the parents' area. idsByLevel is
  // { level: [item ids] }. Words of skipped levels count as learned only if
  // the child really mastered them. Returns null for an unknown child.
  // It also returns skippedLevels, a sorted copy of the child's skipped
  // levels with duplicates removed.
  function childSummary(rules, id, idsByLevel, now) {
    load(now);
    var c = getChild(id);
    if (!c) return null;
    var today = dayKey(now);
    var byLevel = isPlainObject(idsByLevel) ? idsByLevel : {};
    var levels = Object.keys(byLevel).map(Number).filter(function (n) {
      return isInt(n) && n >= 0;
    }).sort(function (a, b) { return a - b; });

    var candidates = levels.filter(function (n) { return n >= c.startLevel; });
    var currentLevel = c.startLevel;
    if (candidates.length > 0) {
      currentLevel = candidates[candidates.length - 1];
      for (var i = 0; i < candidates.length; i++) {
        var n = candidates[i];
        if (!isCompleted(c, n) && c.skippedLevels.indexOf(n) === -1) {
          currentLevel = n;
          break;
        }
      }
    }

    var levelsFinished = Object.keys(c.levels).map(Number).filter(function (n) {
      return isInt(n) && isCompleted(c, n);
    }).sort(function (a, b) { return a - b; });

    var learned = [];
    var stillLearning = [];
    var needsHelp = [];
    var seenL = {}, seenS = {}, seenH = {};
    levels.forEach(function (n) {
      var lvl = c.levels[String(n)];
      var ids = Array.isArray(byLevel[n]) ? byLevel[n] : [];
      if (!isPlainObject(lvl) || !isPlainObject(lvl.items)) return;
      ids.forEach(function (itemId) {
        if (!hasOwn(lvl.items, itemId)) return;
        var it = lvl.items[itemId];
        if (!isPlainObject(it)) return;
        if (isMastered(rules, it)) {
          uniquePush(learned, seenL, itemId);
        } else {
          uniquePush(stillLearning, seenS, itemId);
          if (wrongOf(it) >= 2) uniquePush(needsHelp, seenH, itemId);
        }
      });
    });

    var lastPlayedDay = null;
    c.playDays.forEach(function (d) {
      if (lastPlayedDay === null || d > lastPlayedDay) lastPlayedDay = d;
    });

    var weekday = noonOf(today).getDay(); // 0 is Sunday
    var monday = addDays(today, -((weekday + 6) % 7));
    var sunday = addDays(monday, 6);
    var week = {};
    c.playDays.forEach(function (d) {
      if (d >= monday && d <= sunday) week[d] = true;
    });

    var skipped = c.skippedLevels.slice().sort(function (a, b) { return a - b; });
    var skippedLevels = skipped.filter(function (n, i) { return i === 0 || n !== skipped[i - 1]; });

    return {
      currentLevel: currentLevel,
      levelsFinished: levelsFinished,
      learned: learned,
      stillLearning: stillLearning,
      needsHelp: needsHelp,
      lastPlayedDay: lastPlayedDay,
      daysThisWeek: Object.keys(week).length,
      stars: c.stars,
      skippedLevels: skippedLevels
    };
  }

  // ---------- Backup ----------

  // The backup file text: the whole version 2 record inside a small wrapper.
  function exportBackup(now) {
    load(now);
    return JSON.stringify({
      app: 'arabyo',
      kind: 'backup',
      version: RECORD_VERSION,
      createdDay: dayKey(now),
      progress: store ? store : emptyRecord()
    });
  }

  var BACKUP_KEYS = ['app', 'createdDay', 'kind', 'progress', 'version'];

  // The parsed backup, or null unless text has exactly the backup shape with
  // a valid version 2 record inside, checked strictly: every item record and
  // every day field must be valid.
  function parseBackup(text) {
    if (typeof text !== 'string') return null;
    var obj;
    try {
      obj = JSON.parse(text);
    } catch (err) {
      return null;
    }
    if (!isPlainObject(obj)) return null;
    var keys = Object.keys(obj).sort();
    if (keys.join(',') !== BACKUP_KEYS.join(',')) return null;
    if (obj.app !== 'arabyo' || obj.kind !== 'backup' || obj.version !== RECORD_VERSION) return null;
    if (!isDayKey(obj.createdDay) || !validRecord(obj.progress, true)) return null;
    return obj;
  }

  // { createdDay, children: [names] } for a valid backup text, or null.
  function readBackup(text) {
    var obj = parseBackup(text);
    if (!obj) return null;
    var children = obj.progress.children;
    return {
      createdDay: obj.createdDay,
      children: Object.keys(children).map(function (id) { return children[id].name; })
    };
  }

  // Replaces the whole record with the backup's and returns true, or returns
  // false and changes nothing.
  function restoreBackup(text) {
    var obj = parseBackup(text);
    if (!obj) return false;
    load();
    store = deepCopy(obj.progress);
    save();
    return true;
  }

  function setLastBackupDay(now) {
    ensureStore(now).lastBackupDay = dayKey(now);
    save();
    return true;
  }

  // True when BACKUP_DAYS or more calendar days have passed since
  // lastBackupDay or, when it is null, since the earliest createdDay of a
  // child with at least one item record. False when there is no such day.
  function backupDue(now) {
    load(now);
    if (!store) return false;
    var base = store.lastBackupDay;
    if (base === null) {
      Object.keys(store.children).forEach(function (id) {
        var c = store.children[id];
        var hasItem = Object.keys(c.levels).some(function (key) {
          return Object.keys(c.levels[key].items).length > 0;
        });
        if (hasItem && (base === null || c.createdDay < base)) base = c.createdDay;
      });
    }
    if (base === null) return false;
    return daysBetween(base, dayKey(now)) >= BACKUP_DAYS;
  }

  // ---------- Rounds ----------

  // Plans one round from the level's item ids in teaching order. Saves
  // nothing. Returns { newIds, reviewIds }.
  function planRound(rules, level, ids, now) {
    load(now);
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
    activeChildId: activeChildId,
    listChildren: listChildren,
    addChild: addChild,
    renameChild: renameChild,
    setAnimal: setAnimal,
    deleteChild: deleteChild,
    setActiveChild: setActiveChild,
    recordStar: recordStar,
    setStartLevel: setStartLevel,
    childSummary: childSummary,
    exportBackup: exportBackup,
    readBackup: readBackup,
    restoreBackup: restoreBackup,
    setLastBackupDay: setLastBackupDay,
    backupDue: backupDue
  };
})();
