# Progress record format

This guide describes how Arabyo saves each child's progress on the device, and the backup file a parent can save. The code is in [`js/progress.js`](../js/progress.js). Content files are described in [content-format.md](content-format.md).

Progress never leaves the device. There are no accounts and no server. The record is kept in the browser's `localStorage` under the key `arabyo-progress`, as JSON text.

## The version 2 record

```json
{
  "version": 2,
  "activeChild": "child-1",
  "lastBackupDay": null,
  "children": {
    "child-1": {
      "name": "",
      "animal": "cat",
      "createdDay": "2026-12-02",
      "startLevel": 0,
      "skippedLevels": [],
      "playDays": ["2026-12-02", "2026-12-03"],
      "stars": 4,
      "levels": {
        "0": {
          "items": {
            "cat": {
              "firstSeenDay": "2026-12-02",
              "correct": 3,
              "correctDays": ["2026-12-02", "2026-12-03"],
              "masteredDay": "2026-12-03",
              "reviewIndex": 1,
              "dueDay": "2026-12-04",
              "wrongFirst": 1
            }
          },
          "completedDay": null
        }
      }
    }
  }
}
```

A day is always the device's local calendar day, written `YYYY-MM-DD`.

### Top level

| Field | Type | Meaning |
| --- | --- | --- |
| `version` | `2` | The record format version. |
| `activeChild` | string or `null` | The id of the child who is playing now. It must be a key of `children`, or `null`. |
| `lastBackupDay` | day or `null` | The day a backup file was last saved, or `null` if never. |
| `children` | object | The children, keyed by id (`child-1`, `child-2`, ...). At most 6. |

### A child

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string | The name a parent typed, trimmed at both ends. May be `""`. |
| `animal` | string | The item id of the child's animal picture, for example `cat`. No two children have the same animal. |
| `createdDay` | day | The day the child was added. |
| `startLevel` | integer, 0 or more | The level the child starts at, set by a parent or a placement test. |
| `skippedLevels` | integers | Levels below `startLevel` the child did not complete. They are never removed. |
| `playDays` | days | The distinct days the child earned a star. |
| `stars` | integer, 0 or more | Stars earned, one per finished activity. |
| `levels` | object | Progress per level, keyed by level number as a string (`"0"`). |

### A level

| Field | Type | Meaning |
| --- | --- | --- |
| `items` | object | One record per word the child has seen, keyed by item id. |
| `completedDay` | day or `null` | The day enough words of the level were mastered. |

### An item

The fields and rules are the same as in version 1, plus `wrongFirst`.

| Field | Type | Meaning |
| --- | --- | --- |
| `firstSeenDay` | day | The day the word was first asked. |
| `correct` | integer | Right first taps. |
| `correctDays` | days | Distinct days with a right first tap. |
| `masteredDay` | day or `null` | The day the word was mastered. |
| `reviewIndex` | integer | Position in the review steps of `rules.reviewDays`. |
| `dueDay` | day | The day the word should come back. |
| `wrongFirst` | integer | Wrong first taps. It only ever goes up. A missing value counts as 0. |

The numbers that decide mastery and review (how many right answers, on how many days, after how many days a word returns) come only from the `rules` object in `content/levels.json`.

### Which child an answer belongs to

Answers, stars and rounds use the active child. When no child is active and there is exactly one child, that child is used and becomes active. When there is no child at all and something must be saved, a child `child-1` with animal `cat`, an empty name and today as `createdDay` is made and becomes active. When there are several children and none is active, nothing is saved. Reading never creates a child.

### When a record is refused

These rules apply both to the record saved on the device and to the record inside a backup file:

- the top level must have exactly the fields `version`, `activeChild`, `lastBackupDay` and `children`, and each child exactly the eight fields in the table above; an extra or a missing field is refused;
- a level may have only `items` and `completedDay` (`completedDay` may be missing), and an item only the fields in the item table (`wrongFirst` may be missing);
- no two children may share the same `animal`;
- every `name` must be a string already trimmed at both ends (`" One "` is refused).

A saved record that breaks a rule is never overwritten: progress is kept in memory for this session only and a warning is written to the browser console.

## Migration from version 1

A version 1 record held one child with only its levels:

```json
{ "version": 1, "activeChild": "child-1",
  "children": { "child-1": { "levels": { "0": { "items": {}, "completedDay": null } } } } }
```

The first time a version 1 record is read, it is converted once to version 2:

- the child keeps its id, and its levels and items are copied unchanged;
- `name` is `""`, `animal` is `"cat"`, `startLevel` is `0`, `skippedLevels` is `[]`, `stars` is `0`;
- `playDays` holds the distinct days found in the items' `firstSeenDay` and `correctDays`, sorted;
- `createdDay` is the earliest of those days, or today if there are none;
- `activeChild` stays the same and `lastBackupDay` is `null`.

The new record is written only after it is fully built and checked.

## When the saved text is not used

If the stored text cannot be parsed, has a version other than 1 or 2, or does not have the shape described here, it is never overwritten. Progress for that session is kept in memory only, and a message goes to the browser console with `console.warn`. If storage cannot be opened or a write fails, progress is also kept in memory only. Nothing is shown on the child's screen.

## Backup file

The backup file is JSON text with exactly these five fields:

```json
{
  "app": "arabyo",
  "kind": "backup",
  "version": 2,
  "createdDay": "2026-12-15",
  "progress": { "version": 2, "activeChild": null, "lastBackupDay": null, "children": {} }
}
```

| Field | Value |
| --- | --- |
| `app` | always `"arabyo"` |
| `kind` | always `"backup"` |
| `version` | always `2` |
| `createdDay` | the day the file was made |
| `progress` | the whole version 2 record |

A backup is accepted only if it has exactly these five fields with these values, a real day in `createdDay`, and a valid version 2 record in `progress` (all the rules above, at most 6 children). Anything else is refused. A refused restore changes nothing. An accepted restore replaces the whole record on the device, all children included.

The record inside a backup is checked more strictly than the record already saved on the device:

- every day field must be a real calendar day (`2026-02-30` is refused): each child's `createdDay` and every `playDays` entry, `lastBackupDay` (or `null`), and each level's `completedDay` (`null` or missing is allowed);
- `stars`, `startLevel` and every `skippedLevels` entry must be whole numbers, 0 or more;
- every item record must be complete: `firstSeenDay` and `dueDay` are real days, `correct` and `reviewIndex` are whole numbers 0 or more, `correctDays` is a list of real days, `masteredDay` is `null` or a real day, and `wrongFirst` is a whole number 0 or more or missing (missing counts as 0, as for items converted from version 1).

The values in the record saved on the device are not checked this strictly, so progress saved by earlier versions is never treated as unreadable. The field names, shared animals and trimmed names are checked in both, as described above.

A backup is due when 14 or more calendar days have passed since `lastBackupDay`. If no backup was ever saved, the days are counted from the earliest `createdDay` of a child who has at least one item record. With no such child, no backup is due.
