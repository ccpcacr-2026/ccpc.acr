# Marks Entry page

Sidebar item **Marks Entry** (module key `marks_entry`, nav id `nav-marks-entry`, hash `#marks_entry`). Source: `public/js/marks-entry.js` (plain file, loaded on demand, served no-store), bridge in `_src/app.js` (`loadMarksEntryView`).

## What a person sees
- Home: one card per subject in one section (all open parts together), grouped by exam/class, filter by exam, class and search. A school-wide list starts on the first class.
- Sheet (desktop): grid, one column per part. Enter / arrows move, paste from Excel fills a block, over-full marks go red at once, Bangla digits are converted, autosave 6 s after the last key, drafts kept on the device, stats per part underneath.
- Sheet (phone, ≤760 px): one part at a time (tabs), one student at a time, **Next** goes to the next student of the same part; list view, "go to first blank", Save.
- Excel: one worksheet per sheet in the designed layout (title lines, dark header, yellow input cells, Total formula, banded rows) plus a hidden `_key` worksheet; CSV for one sheet. Upload reads Excel/CSV, matches by ID (roll as fallback), shows a preview (changes, unchanged, problems), blank cells are ignored unless ticked, nothing saved until Apply.
- Look: 8 themes (Classic, High contrast, Warm paper, Mint, Night, Large print, Colour-blind safe, My colours). "On this device" or, for Admin, "For everyone".

## Who may enter (server, per sheet — `_marksWho` in `app/api/student-admin/route.js`)
- Admin / Student Portal Admin / super admin: every sheet.
- Subject teacher: subjects assigned in Marks Entry Teachers (`exam.subject_teachers`).
- Class teacher: every subject of their own class/section **only when** the Admin switched on "Class teachers can enter…" (Look box → For everyone; stored in `teacher_staff.system_settings` key `marks_entry_settings`).
- Anyone else sees an empty page. Locked exam or closed part: read only.

## Actions
`get_my_marks_sheets`, `get_marks_sheet`, `save_marks_sheet` (per-cell validation: number, 0..full marks, student in section, part open; refused cells come back with a reason), `get_marks_entry_settings`, `save_marks_entry_settings` (Admin). All in `STAFF_OPEN_ACTIONS`; the old per-part actions (`get_marks_entry_cards`, `get_exam_marks_for_entry`, `save_exam_marks_bulk`) and the Exams → Marks Entry tab are unchanged.

## Exam admin tabs (Progress, Exams) — `public/js/exam-admin.js`
Shown at the top of the Marks Entry page only to people with the Exams tab (`can_setup` in `get_my_marks_sheets`). Loaded on demand by `gotoTab` in marks-entry.js. The old Exams page also has a green banner linking to both (`loadMarksEntryView('exams' | 'progress')`).
- **Progress**: classes down, subjects across, % of marks typed per cell (computed from `get_my_marks_sheets`, which gives Admin every sheet). Tap a cell: sections with part counts, the subject teacher(s) (`get_entry_owners`), "Open sheet", "Remind the teacher" (`nudge_marks_teachers` writes a `marks_reminder` row to `notifications`). Phone: one card per class with subject chips.
- **Exams**: every exam group (term + name + parts) with a plain-words checklist from `get_exam_readiness`: classes have students; full marks > 0 and weights add to 100% when the exam uses all parts of a subject; subjects with none of the ticked parts; subjects with no teacher in `subject_teachers`; entry open; locked classes. Each failing line has one button (open entry, unlock, or jump to Subject Setup / Marks Entry Teachers on the old page via the `legacy` bridge). Close entry / Open entry buttons set `exams.open_parts` to `[]` / `null`.
- **New exam** (one screen): name (chips CT-1, CT-2, Half Yearly, Annual, Model Test), year, "part of" period, classes (School / College / Honours with All / None), what is marked (parts), entry now or closed. `create_exam_easy` finds or creates the term (by name + year), finds or creates the exam pattern (same set of parts, else named "CT + CQ + MCQ"), then creates one exam per class (a class that already has that name in the period is skipped). "Start from an earlier exam" copies classes, parts and period.
- Actions are listed in `ADMIN_TAB_ACTIONS.exams`: `get_exam_wizard_info`, `create_exam_easy`, `get_exam_readiness`, `get_entry_owners`, `nudge_marks_teachers`. No schema change.

## Not done yet
Deadlines and automatic reminders (needs a column: supabase_admin OK), "overdue" colour on the board, absent flag (blank is treated as no mark), hardening of the old `save_exam_marks_bulk` (it still does not check the subject owner), removing the old Exams → Marks Entry tab and renaming the other Exams tabs.

## Old Exams page (cleaned up)
- The Exams → "Marks Entry ›" tab now simply opens the sidebar Marks Entry page; the Exams page opens on Subject Setup. "Term / Exam Setup" is labelled "(advanced)".
- `save_exam_marks_bulk` (old path) now applies the same rules as the new page: only the subject's own teacher (or the exam admin) may write, and every mark must be a number from 0 to the part's full marks, otherwise nothing is saved.
