# phncourses

All the courses for **PhantomCourses**, **Nugget Learn** and **phantomcourses.vercel.app**.

The apps and the site check this repo every time they open. Change a course here, and everyone gets it, with no new APK needed. (raw.githubusercontent.com can take about 5 minutes to show a change.) The apps keep a saved copy, so they still work offline.

- `courses.txt`: which courses show up, in order, one id per line. Lines starting with `#` are skipped, so you can hide a course without deleting it.
- `courses/<id>.txt`: one file per course.

⚠️ Lesson checks (`@@check`) are JavaScript that runs inside the app. Only accept pull requests from people you trust, and read any `@@check` before merging.

## Make your own course

1. Make a file in `courses/`, like `courses/mycourse.txt`.
2. Add its id (`mycourse`) to `courses.txt`.
3. Commit. Open the app (twice) and it's there.

The smallest course:

```
@@course
id: mycourse
name: My Course
lang: js
icon: ⭐
color: #E5232E
blurb: One line that shows on the home screen.
about: A longer intro at the top of the course. **bold** and `code` work.

@@unit First unit

@@lesson Hello
The lesson text. Use **bold**, `code` and lines starting with "- " for lists.
@@ex
console.log("This example shows above the task");
@@task
Print `Hi!`
@@sol
console.log("Hi!");
```

Check passes when the learner's output is the same as the output of `@@sol`.

## Every marker

| Marker | What it does |
|---|---|
| `@@course` | Course info, one `key: value` per line: `id`, `name`, `lang`, `icon`, `color`, `blurb`, `about`, and `hidden: yes` to hide it from the list. |
| `@@unit Name` | Starts a unit (a group of lessons). |
| `@@lesson Title` | Starts a lesson. The text after it is the explanation. Titles must be different inside a course. |
| `@@lang python` | Use another language for this one lesson. |
| `@@ex` | Example code, shown with a Run button. |
| `@@task` | What the learner has to do. |
| `@@start` | Code that's already in the editor. |
| `@@sol` | The answer. Its output is what Check compares to. |
| `@@hint` | A hint button. |
| `@@stdin` | What the Input box holds (for `input()`, `prompt()`, `ask`…). |
| `@@code` | Must-have code, one regex per line, then `;;` and a message: `for\s*\( ;; Use a for loop.` Start with `(?i)` to ignore capitals. |
| `@@out` | Output the learner's code must print, instead of comparing with `@@sol`. |
| `@@has` | Text the output must contain, one per line. |
| `@@check` | JavaScript that returns `true`, or a message saying what's wrong. For normal languages it gets `out, code, stdin`. For web languages it gets `doc, win, code` and can `await`. |
| `@@quiz` | A multiple-choice question: question line, then `* right answer` and `- wrong answer` lines. |
| `@@review` | Questions for the unit's review quiz (same format as `@@quiz`, blank line between questions). Put it right after `@@unit`. |
| `@@html` | HTML the CSS lessons style (for the whole course, a unit or one lesson). |

## Languages (`lang:`)

`js` JavaScript · `ts` TypeScript · `python` · `lua` · `c` · `cpp` C++ · `sql` · `ps` PhantomScript · `psg` PhantomScript Games · `ws` Whitespace (write code with S, T and L) ·
`html` · `css` · `three` 3D JavaScript (three.js) · `bm` bookmarklets · `esp32` Arduino C++ for ESP32 · `xml`, `java`, `gradle`, `yaml` (checked, not run)

## App files (`apps/`)

`apps/phantomcourses/` and `apps/nuggetlearn/` hold the apps' web files (app.js, the runners, the built-in lessons). The Android apps download updates from here on every start, and the website copies `apps/phantomcourses/`. They are copies of `app/src/main/assets` in the (private) app repos, so change both together.
