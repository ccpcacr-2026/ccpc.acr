// Teacher app: the XP badge in the top bar and the "how to build XP" list.
// Needs xp-counter.js. The values come from the XP rules; the hints are here.
(function () {
  'use strict';
  if (!window.CCPCXpCounter) return;

  const HOW = {
    t_counselling: 'Diary → New entry → Counselling, then pick the student.',
    t_diary: 'Diary → New entry → Homework, Compliment or Wish.',
    t_discipline: 'Diary → New entry → Discipline.',
    t_report: 'Send a diary entry to a committee, or refer a case to a colleague.',
    t_attendance: 'Record or correct attendance. Counts once for each day recorded.',
    t_interaction: 'Reply on a diary entry, post an announcement or a club notice.',
    t_forum: 'Forum → write a post or reply.',
    t_plan_used: 'A colleague prints, copies or builds a quiz from your plan. Once per teacher for each plan.',
    t_lesson: 'My Lesson Plan → write a plan. Once per topic; imported or copied plans do not count.',
    t_question: 'Question Bank → add a complete question with choices and the correct answer.',
    t_quiz: 'Quizzes → publish a quiz. Counts when a student takes it.',
    t_material: 'Study Material → My material → Add material.',
    t_used: 'Each student who takes your quiz or studies your material.',
    t_review: 'Study Material → Waiting → Check.',
    t_marks: 'Enter exam marks. Once per student, exam and subject.',
    t_omr: 'Create an OMR exam.',
    t_form_review: 'Accept or send back a student group form.',
    t_evaluation: 'Give marks in a committee evaluation.',
    t_active: 'Keep working in the portal. Idle or hidden tabs do not count.',
  };

  const me = () => (window.APP_USER && window.APP_USER.user_id) || '';

  async function ask(action, payload) {
    const res = await fetch('/api/xp', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, payload: payload || {}, user_id: me() }),
      xpQuiet: true,
    });
    const data = await res.json().catch(() => null);
    if (!data || data.result !== 'success') throw new Error((data && data.message) || 'XP is not available right now.');
    return data;
  }

  window.CCPCXpCounter.start({
    // Top right corner: beside the profile picture on phones, beside the bells otherwise.
    slot: () => (window.matchMedia('(max-width: 767px)').matches ? '#xpCounterSlotPhone' : '#xpCounterSlot'),
    who: me,
    load: async () => (await ask('total')).total,
    details: async () => {
      const data = await ask('get_xp');
      const level = data.level;
      return {
        total: data.total,
        line: `${level.name} (level ${level.number}) · ${Math.round(data.month)} this month · ${Math.round(data.today)} today`,
        progress: level.progress,
        rows: data.rules.map(r => ({ label: r.label, hint: HOW[r.key] || '', xp: Number(r.xp), cap: r.daily_cap, earned: Number(data.by_kind[r.key]) || 0 })),
        note: 'XP is worked out from what you save in the portal. Deleting a record takes its XP back.',
        actions: window.loadXpBoardView ? [{ label: '🏆 Teacher leaderboard', run: () => window.loadXpBoardView() }] : [],
      };
    },
  });
})();
