# Heartbreak

A daily trivia run through Newton, Massachusetts.

Every day there are seven questions about Newton: its villages, schools, parks, people, the Green Line and the marathon. You get 25 seconds to name one answer to each. Any valid answer counts, but obvious ones barely move you and rare ones carry you up the course. Points turn into miles, from Lower Falls at mile 16 to the top of Heartbreak Hill at mile 21. A perfect 700 crests the hill.

| Tier | Points | What it means |
| --- | ---: | --- |
| Course record | 100 | The hand-picked gem for that question, chosen fresh each run |
| Elite | 85 | Deep cuts |
| Qualifier | 60 | Solid local knowledge |
| Breakaway | 30 | Better than the obvious answer |
| Drafting | 15 | The "clever" pick that everyone else thought of too |
| The pack | 10 | What most people say first |
| Hit the wall | 0 | Out of time |

There are also training runs (unlimited practice sets that don't count toward stats) and an archive of past days.

## Autocorrect

When you press Enter, the game decides one of these:

- **Exact match**: the name or a known alias ("Newton Center", "Upper Falls", "the Lake", "Comm Ave"). It locks in right away.
- **Close match**: a typo ("thompsonvile"), a missing generic word ("Cabot" for Cabot Elementary School), or a surname alone ("Krasinski"). The box changes to the correct name and shows `"thompsonvile" → Thompsonville`. Press Enter again to take it, or keep typing.
- **Trap**: a common wrong answer with its own message. "Brookline" for a village, "Rosie Ruiz" for a marathon champion.
- **Not on the list**: try again while the clock runs.

Typo tolerance scales with length: none up to 3 letters, then 1, 2 and 3 edits. Swapped letters count as one edit. Case, punctuation, accents, "the", "St./Street/Saint", "Center/Centre" and similar variants are ignored. The code is in `assets/engine.js`.

## Running it

It's a static site with no build step and no dependencies.

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Opening `index.html` straight from disk also works.

Tests need Node 18 or newer:

```sh
npm test
```

They check the matching engine, every question and alias in the bank, the traps, and the schedule. The schedule must give each day seven questions from seven different groups, and a question can't come back within three days.

## Putting it online

GitHub Pages works as-is. Go to **Settings → Pages**, choose **Deploy from a branch**, then pick the branch and the `/ (root)` folder. The `.nojekyll` file is already there.

## Adding questions

Questions live in `assets/prompts.js`. Each answer row is `[name, tier, aliases, note]`:

```js
{
  id: 'villages',                       // unique, never reuse one
  q: "Name one of Newton's 13 villages",
  tag: 'Villages',                      // label on the question card
  group: 'villages',                    // questions sharing a group never run on the same day
  strip: ['village'],                   // generic words players may add or leave off
  a: [
    ['Newton Centre', 'P', ['Newton Center'], 'The village green, Crystal Lake and a D branch stop.'],
    ['Thompsonville', 'R', [], 'The village almost everyone forgets.']
  ],
  traps: { 'Brookline': 'Brookline is its own town, and would like you to know it.' }
}
```

Tiers are `P`, `D`, `B`, `Q`, `E` and `R`.
- Each run picks one `R` answer as that question's course record, so memorizing a single gem doesn't guarantee 100. The other `R` answers score as Elite.
- Give every question at least one `R`, or at least one `E` if it has no `R`.

Run `npm test` after editing. It fails if two answers collide, if a trap is also a valid answer, or if any alias doesn't resolve to its own answer.

The bank has 23 questions, so a question comes back about every three days. More questions mean more variety.

Two things to know about the schedule:
- Day 1 is December 1, 2026, in Eastern time. Day 1's seven questions are pinned in `assets/schedule.js`. The rest come from seeded shuffles of the bank.
- Adding a question reshuffles the days after Day 1. Runs people have already played keep their own questions and answers, because each saved run stores its question ids.

## Sources

The answer lists were checked in December 2026 against Wikipedia, the City of Newton, the Newton Conservators, the DCR, the MBTA, the B.A.A.'s champions list and BC Athletics. A few entries rest on a single source. They are accepted as answers because rejecting a right answer is worse than accepting a borderline one:
- Brimmer and May's municipality.
- St. Sebastian's years in Newton.
- Some small parks, hills and closed schools.

Corrections are welcome.

## Credits

The scoring, which pays for rare answers, was inspired by daily rarity-trivia games like Krillion. Heartbreak is an unofficial fan project. It isn't affiliated with the City of Newton, the B.A.A. or Boston College.
