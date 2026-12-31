-- Menu renamed: "My Class" is now "Class Teacher", "My Classes" is now "Class Coordinator". Help answers follow.
-- Text only; case-sensitive, so the Newsfeed's "My class" tab is left as it is.
UPDATE public.help_kb SET topic = replace(replace(topic, 'My Classes', 'Class Coordinator'), 'My Class', 'Class Teacher'),
  body = replace(replace(body, 'My Classes', 'Class Coordinator'), 'My Class', 'Class Teacher')
  WHERE portal = 'teachers' AND (topic LIKE '%My Class%' OR body LIKE '%My Class%');
UPDATE public.help_faq SET question = replace(replace(question, 'My Classes', 'Class Coordinator'), 'My Class', 'Class Teacher'),
  q_norm = replace(replace(q_norm, 'my classes', 'class coordinator'), 'my class coordinator', 'class coordinator'),
  answer = replace(replace(answer, 'My Classes', 'Class Coordinator'), 'My Class', 'Class Teacher')
  WHERE portal = 'teachers' AND (question LIKE '%My Class%' OR answer LIKE '%My Class%');
