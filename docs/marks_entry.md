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

## Not done yet
Create-exam wizard and readiness checklist, admin progress board, deadlines/reminders, absent flag (blank is treated as no mark), hardening of the old `save_exam_marks_bulk` (it still does not check the subject owner).
