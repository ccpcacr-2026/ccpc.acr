# Aggregated Result: calculation logic (draft for discussion)

The rules below were worked out from the old system's Class Seven transcript (English version, sections D and E, 2026, 91 pages). **Nothing here is built yet.** Please correct any rule and fill in the decisions at the end.

## 1. What goes in

For each student and subject, from both **Half Yearly** and **Annual**: CT, MCQ, CQ and Practical (PR). Not every subject has every part.

| Subject | Full marks | Graded as | In total and GPA |
|---|---|---|---|
| Bangla 1st + 2nd Paper | 100 + 50 | one subject (150) | yes |
| English 1st + 2nd Paper | 100 + 50 | one subject (150) | yes |
| Mathematics | 100 | single | yes |
| Bangladesh and Global Studies | 100 | single | yes |
| Science | 100 | single | yes |
| Religion | 100 | single | yes |
| ICT | 50 | single | yes |
| Work and Life Oriented Education | 50 | single | **no** |

That makes **750 marks** and **7 graded subjects** (maximum total grade points 35). For 50-mark papers, CT is out of 10.

## 2. Marks

1. **Exam total** = CT + (MCQ + CQ + PR) × 0.8
2. **Aggregated CT** = average of the two CT marks
3. **Aggregated MCQ, CQ, PR** = average of the two marks × 0.8
4. **Aggregated total** = average of the two exam totals
5. **Highest Marks** = the highest total in that subject across the class, worked out separately for each of the three blocks

Example (made-up marks, a 100-mark subject):

| | CT | MCQ | CQ | Total |
|---|---|---|---|---|
| Half Yearly | 17 | 25 | 60 | 17 + 85 × 0.8 = **85.00** |
| Annual | 18 | 27 | 64 | 18 + 91 × 0.8 = **90.80** |
| Aggregated | 17.50 | 20.80 | 49.60 | **87.90** |

## 3. Grade scale

| Percentage | Letter | Grade point |
|---|---|---|
| 80 and above | A+ | 5 |
| 70 to below 80 | A | 4 |
| 60 to below 70 | A- | 3.50 |
| 50 to below 60 | B | 3 |
| 45 to below 50 | C | 2 |
| below 45 | F | 0 |

## 4. Subject grades

**Single subjects:** the exact percentage, no rounding (79.2% is A). The sample shows no separate pass mark for CQ or MCQ.

**Bangla and English:** the two papers are added and graded out of 150. A student can pass even if one paper alone is below 45%. The old system rounds differently in different blocks:

| Block | Rounding |
|---|---|
| Half Yearly and Annual | Round each paper to a whole number, add them, then round the percentage **up** |
| Aggregated | Add the two aggregated totals, round that sum to a whole number, and use the exact percentage |

This can give a surprising result (made-up marks):

| | 1st Paper | 2nd Paper | Calculation | Grade |
|---|---|---|---|---|
| Half Yearly | 72.40 | 31.60 | 72 + 32 = 104, 69.33% rounded up to 70% | A |
| Annual | 71.50 | 32.20 | 72 + 32 = 104, 69.33% rounded up to 70% | A |
| Aggregated | 71.95 | 31.90 | 103.85 rounded to 104, 69.33% | **A-** |

## 5. GPA, letter grade and remarks

- **GPA** = total grade points of the 7 subjects ÷ 7, to two decimals.
- **Total Marks** = the sum of the nine papers, without Work and Life.
- Failing any subject makes the overall letter **F** and the remark **Fail**.

| GPA | Letter | Remark |
|---|---|---|
| 5.00 | A+ | Excellent |
| 4.00 to 4.99 | A | Very Good |
| 3.50 to 3.99 | A- | Need Improvement |
| 3.00 to 3.49 | B | Try to improve more |
| 2.00 to 2.99 | C | Try to improve more |
| any fail | F | Fail |

## 6. Merit position

- Passed students only; failed students show **N/A**.
- Ordered by **GPA first, then total marks**.
- Counted across all sections of the class.
- Worked out separately for Half Yearly, Annual and Aggregated.

## 7. Where the old system is inconsistent

| What | Sample pages |
|---|---|
| Six Aggregated subject totals are 0.8 to 1 mark low: an absent part is stored as a negative code, and the Aggregated block adds it as a mark | 39, 41, 53, 84, 87, 90 |
| One Bangla grade does not follow the rounding rule in section 4 | 41 |
| A failed student gets GPA 0.00 in Half Yearly and Annual, but a number (such as 3.57, grade F) in Aggregated | for example 9 |
| Absent for the whole Half Yearly: the table shows Aggregated marks, but the summary box shows total 0.00 | 47, 91 |

## 8. Decisions needed

| # | Question | Suggestion | Decision |
|---|---|---|---|
| 1 | GPA of a failed student: 0.00, or the calculated number with F? | 0.00 in all three blocks | |
| 2 | Pass Bangla and English on the combined mark, even if one paper is below 45%? | Yes, as the sample does | |
| 3 | Rounding for Bangla and English: copy the old system, or one rule for all three blocks? | One rule: round the sum, exact percentage | |
| 4 | Is there a separate pass mark for CQ or MCQ? | No | |
| 5 | The six lower totals come from the absent code. Is that meant as a penalty? | No, count an absent part as 0 | |
| 6 | Absent for a whole exam: fail, or aggregate from the one exam taken? | Show real marks, grade F | |
| 7 | Do Bangla and English versions share one merit list? | Yes | |
| 8 | Two students with the same GPA and total: who comes first? | Lower roll number | |
| 9 | How should attendance be filled in: per exam or for the year? | Blank for now | |
| 10 | When is a student "Passed", "Passed Under Consideration" or "Failed", and who decides? | Filled by hand for now | |
| 11 | Are these rules the same for Classes Six, Eight and Nine, and for groups with a 4th subject? | Needs a sample of each | |

## 9. Proposed build (after the decisions)

1. Take marks from the saved Half Yearly and Yearly records, so nothing is typed again. ("Yearly" there means the Annual exam.)
2. Calculate with the agreed rules and show a preview with a list of failed and absent students.
3. Save the Aggregated result.
4. Print the three-block transcript, one page per student, and a class tabulation sheet.
