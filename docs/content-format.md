# Content file format

This guide is for contributors who add or change Arabyo's learning content (levels, words, images and sounds). The curriculum itself is described in [curriculum.md](curriculum.md).

All content lives in the `content/` folder: plain JSON files saved as UTF-8 (no BOM), plus each level's image and audio files. The code never contains curriculum content: it only reads the files in `content/`, so changing the curriculum never needs a code change.

## Layout

```text
content/
  levels.json          list of all levels, in order
  level-0/
    level.json         the level file for level 0
    photos/            photo files for level 0
    audio/
      ar/              Arabic recordings
      sv/              Swedish recordings
  level-1/
    ...
```

There is one folder per level, named `level-N` (for example `content/level-0/`). Each level folder holds its own level file and its own images and audio, so a level can be downloaded on its own when the child reaches it.

All image and audio paths inside a level file are relative to that level's folder. For example, `photos/cat.jpg` in `content/level-0/level.json` means `content/level-0/photos/cat.jpg`.

## levels.json

`content/levels.json` lists every level. The order of the `levels` array is the level order.

```json
{
  "levels": [
    { "level": 0, "folder": "level-0", "file": "level.json", "contentVersion": 1 }
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `level` | integer | The level number (0 to 8). |
| `folder` | string | The level's folder, relative to `content/`. |
| `file` | string | The level file's name inside that folder. |
| `contentVersion` | integer | The level's content version. Must match `contentVersion` in the level file. |

## Rules

`content/levels.json` also has a top-level `rules` object, next to `levels`. It holds the numbers of the mastery and review rules from the curriculum, used by every level:

```json
"rules": {
  "masteryCorrect": 3,
  "masteryDays": 2,
  "levelCompleteShare": 0.9,
  "reviewDays": [1, 3, 7],
  "roundSize": 6,
  "newPerRound": 2,
  "newPerRoundAtStart": 3,
  "startUntilSeen": 4
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `masteryCorrect` | positive integer | Correct answers a word needs to count as mastered. |
| `masteryDays` | positive integer | Different days those correct answers must fall on. |
| `levelCompleteShare` | number above 0, at most 1 | Share of the level's items that must be mastered for the level to be complete (0.9 means 90%). |
| `reviewDays` | list of increasing positive integers | Days until a mastered word comes back: after the first, then the next; after the last, it keeps coming back at the last interval. |
| `roundSize` | positive integer | Questions in one round. |
| `newPerRound` | positive integer | New words in a round; the rest of the round is review. At most `roundSize`. |
| `newPerRoundAtStart` | positive integer | New words in a round at the very start, with no review. At most `roundSize`. |
| `startUntilSeen` | positive integer | The start pattern is used while the child has seen fewer than this many words. |

These are the curriculum's starting numbers, to be tuned after testing with children. The code reads them from this file, so changing them never needs a code change.

## Level file

Each level file (for example `content/level-0/level.json`) has these top-level fields:

| Field | Type | Meaning |
| --- | --- | --- |
| `level` | integer | The level number. Must match the entry in `levels.json`. |
| `contentVersion` | integer | The level's content version. Must match the entry in `levels.json`. |
| `items` | array | The level's items (for level 0, words), in teaching order. |

Each item in `items` has these fields:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | The item's id (see [id rules](#id-rules)). |
| `word` | string | The word in Arabic, fully vowel-marked, in dictionary form with tanween. |
| `syllables` | array of strings | The spoken syllables in order, each fully vowel-marked, in pausal form (see [Arabic text](#arabic-text)). |
| `category` | string | One of `animals`, `food`, `home`, `body`. |
| `sv` | string | The Swedish meaning. |
| `image` | string | Path to the photo: `photos/<id>.jpg`. |
| `audioAr` | string | Path to the Arabic recording of the word: `audio/ar/<id>.mp3`. |
| `audioSv` | string | Path to the Swedish recording of the meaning: `audio/sv/<id>.mp3`. |

## id rules

- Unique within the level.
- Lowercase ASCII letters, digits and hyphens only (for example `cat`, `ice-cream`).
- The English name of the word.
- Also used in the item's asset file names (`photos/<id>.jpg`, `audio/ar/<id>.mp3`, `audio/sv/<id>.mp3`), so changing an id means renaming its files too.

## Arabic text

- All Arabic text in the content files is fully vowel-marked (full tashkeel). Marks are only removed gradually in level 8, as described in the curriculum.
- `word` is the dictionary form with tanween, for example `قِطَّةٌ`.
- `syllables` follow the pausal spoken form: how the word sounds when it is said alone, without tanween and with the final sound stopped. For example `قِطَّةٌ` is said `قِطْ` + `طَهْ`. This is what the child hears and claps along to.

## Categories

`category` is one of `animals`, `food`, `home`, `body`. More categories from the curriculum (such as colours and numbers) will be added to this list when their words are added.

## Images

- Images are realistic photos, close to real life: the object alone on a plain background, in one consistent style.
- Each photo is generated once with ElevenLabs before it enters the project, like the audio files. The app itself never contacts ElevenLabs, any AI service or any service outside the device.
- Photos are owned by the project and published under CC BY-SA 4.0 like the rest of the content. The project owner approves every photo before it is added.
- Why: a young child learns a word better from a picture close to real life than from a simplified drawing.
- Each photo is a 512×512 JPEG of about 50 KB, saved at `photos/<id>.jpg` in the level folder.
- A word with no clear photo is removed from the content. It is never given a wrong or misleading picture.

## Audio

- Audio files are ready-made MP3 files made with ElevenLabs, using one fixed Arabic voice and one fixed Swedish voice. They are made once, before they enter the project.
- The app itself never contacts ElevenLabs, any AI service or any service outside the device. It only plays the MP3 files in the level folder.
- Arabic audio (`audio/ar/<id>.mp3`) says the word in its pausal spoken form, the way it sounds alone. Swedish audio (`audio/sv/<id>.mp3`) says the Swedish meaning.
- A sound's pronunciation is checked before the file is added.

## Content versions

Whenever any file of a level changes (its level file, an image or a sound), bump that level's `contentVersion` by 1, in both `levels.json` and the level file, and keep the two equal. Installed devices use this number to know they must download the level's new content.

## Credits

Every new image or sound must be listed in [CREDITS.md](../CREDITS.md) with its source and licence before it is published (before it is added to the project or pushed).

## Images and audio files

For level 0, all 20 items now have their image at `content/level-0/photos/<id>.jpg`, their Arabic audio at `content/level-0/audio/ar/<id>.mp3` and their Swedish audio at `content/level-0/audio/sv/<id>.mp3`, at the paths given in the level file.

## Letters board

- `content/letters/` holds the letters board's 28 recorded letter names (one MP3 per letter), `letterNames.json` (for each letter: `letter`, its marked `name` and `file`) and the GFDL 1.2 licence text `LICENSE-GFDL-1.2.txt`.
- The board is an agreed exception in [curriculum.md](curriculum.md). It is not a level, it is not in `levels.json`, it has no `contentVersion` and it records no progress.
- `letterNames.json` is kept exactly as it was in the old version: only the file name at the end of each `file` path is used, loaded from `content/letters/`, and its `_comment` describes how the old app worked, while Arabyo uses no text-to-speech or AI and plays only the recorded files.
- Its sounds are licensed under GFDL 1.2, as listed in [CREDITS.md](../CREDITS.md).

## Licence

Content (images, audio and text, including the files in `content/`) is licensed under CC BY-SA 4.0 — see [LICENSE-CONTENT.md](../LICENSE-CONTENT.md). The code is MIT-licensed and never contains curriculum content; it only reads `content/`.
The one exception is the letters-board recordings in `content/letters/`, which are licensed under GFDL 1.2, not CC BY-SA 4.0.
