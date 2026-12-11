-- A club notice can be for one branch (e.g. only "Astronomy" in Science
-- Club). branch_id null = for the whole club, which is what every notice
-- posted before this meant. Deleting a branch removes its own notices rather
-- than silently turning them into whole-club ones.
alter table teacher_staff.club_notices
  add column if not exists branch_id bigint references teacher_staff.club_branches(id) on delete cascade;
create index if not exists club_notices_branch_idx on teacher_staff.club_notices (branch_id) where branch_id is not null;

notify pgrst, 'reload schema';
