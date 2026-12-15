-- Administration and System are now one screen for Admins (grouped tabs:
-- People & access, School setup). HR / VP / Principal keep a "Users & Access"
-- link. Update the Gyany help topics that still sent people to "System".
-- Additive text updates only; safe to re-run.

update public.help_kb set
  body = 'Administration is the home screen for school management: people, classes and school records, depending on your role. Choose a section on the screen to open it. Most pages have a search box at the top and filters so you can find a person or record quickly. Admins also set things up here, with two groups of tabs: People and access (Users, Register, Module Access, Per-person Access, Profile Privacy) and School setup (Committees, Parameters, Routine Settings, Appearance).',
  updated_at = now()
where portal = 'teachers' and topic = 'Administration';

update public.help_kb set
  body = replace(body, 'under System, Routine Settings', 'under Administration, Routine Settings'),
  updated_at = now()
where portal = 'teachers' and topic = 'Routine' and body like '%under System, Routine Settings%';

update public.help_kb set
  body = 'Admins choose which roles can open which screens in Administration, under Module Access, or in the Permission Control menu. Tick a screen for a role and save. If someone cannot see a screen they need, ask an Admin to tick it for their role.',
  updated_at = now()
where portal = 'teachers' and topic = 'Module Access and Permission Control';

update public.help_kb set
  topic = 'Users and access (Administration)',
  body = 'For an Admin, Administration has two groups of tabs. People and access: Users (people and their roles), Register, Module Access (which role sees which screen), Per-person Access and Profile Privacy. School setup: Committees, Parameters, Routine Settings and Appearance. Pick a tab, change a setting and press Save. HR, VP and Principal open the Users and Access menu instead, which has Users, and Register for HR and VP.',
  keywords = case when keywords ~* '\msystem\M' then keywords else keywords || ' system' end || case when keywords ~* '\musers\M' then '' else ' users' end,
  updated_at = now()
where portal = 'teachers' and topic = 'System'
  and not exists (select 1 from public.help_kb k where k.portal = 'teachers' and k.topic = 'Users and access (Administration)');
