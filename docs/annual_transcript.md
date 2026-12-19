# Academic Transcript — Annual

Written for: whoever maintains the exam module.

The Annual transcript prints three result blocks on one sheet: **Half Yearly**,
**Annual** and **Aggregated** (the average of the two). It is the saved template
**Academic Transcript — Annual** and is rebuilt by `scripts/build_transcript_annual.js`.
The Half Yearly template (`docs/half_yearly_transcript.md`) is unchanged.

## What was added to the engine

- **Result blocks** (`groups` in the template config, `lib/result-groups.mjs`).
  `{ label, sources: [0, 1] }` adds up those exams of the template; `{ label, of: [0, 1] }`
  averages earlier blocks. Each block gets, per subject: Total Marks, Out of, %, Grade,
  GP, Highest in class, and part marks (averaged for an `of` block). Per student: total,
  GPA, total grade points, grade, position in class and in section.
- **Paths** for columns and text: `sub.@.grp.<n>.final|full|percent|grade|gp|pass|highest`,
  `sub.@.grp.<n>.part|partconv|partfull.<Part>`, and `result.grp.<n>.total|gpa|gp_total|letter_grade|position|section_position|pass`
  (also usable in text blocks as `{result.grp.2.gpa}`). The path pickers list them under each block's name.
- **`gpa_exclude_names`**: a subject that has marks and a grade but is not in the total or the GPA
  (Arts & Crafts). Printed with its own grade, left out of Total Marks, GP total, GPA and position.

## How the numbers add up (checked against the printed sheet)

- Block total = CT + written marks × 80%. e.g. Bangla 1st Paper, Half Yearly: 14 + 80 × 0.8 = 78.00.
- Aggregated = the average of each part, then added: CT (14 + 17) / 2 = 15.50, MCQ (16.8 + 18.4) / 2 = 17.60,
  CQ 47.20, Total 80.30. Tests in `tests/result-groups.test.mjs` use these exact figures.
- GPA counts 1st + 2nd papers as one subject (7 subjects): 31.00 / 7 = 4.43.

## To set up before it prints a full sheet

1. Create the term **Annual Exam 2026** with exams **CT-2 2026** and **Annual 2026** (Term / Exam Setup),
   enter marks, then run `node scripts/build_transcript_annual.js` again so the template picks them up.
   (Names are assumptions; change `ANNUAL_TERM` and the exam names at the top of the script if yours differ.)
2. Attendance counts 1 Jan – 31 Dec 2026 (one range for the whole sheet).
3. **Promotion Information** is printed blank (class, section, roll) for hand filling; there is no promotion step yet.
4. **Previous Result** still prints a fixed 0.00.
5. Signatures (Vice Principal, Principal) are set in Design Sheet as for the Half Yearly template.

## Differences from the printed sheet

- Arts & Crafts stays in its place in the table (the printed sheet puts it under the totals row).
- Attendance is one box for the year, not one per block.
