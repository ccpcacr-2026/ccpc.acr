-- Value of the day: an ordered list; every working day (school or college open, by the calendar)
-- takes the next one and the list starts again when it ends,
-- and from number 1 every January. Run as supabase_admin. Additive.
CREATE TABLE IF NOT EXISTS teacher_staff.institution_values (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  position   int  NOT NULL,
  title      text NOT NULL,
  title_bn   text NOT NULL DEFAULT '',
  detail     text NOT NULL DEFAULT '',
  created_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS institution_values_position ON teacher_staff.institution_values (position, id);

-- which value each working day had
CREATE TABLE IF NOT EXISTS teacher_staff.institution_value_days (
  value_date date PRIMARY KEY,
  value_id   bigint REFERENCES teacher_staff.institution_values(id) ON DELETE SET NULL,
  position   int NOT NULL
);

ALTER TABLE teacher_staff.institution_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_staff.institution_value_days ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON teacher_staff.institution_values, teacher_staff.institution_value_days TO service_role;

-- Today's value (Dhaka date). Fills the working days since the last one that was recorded.
-- On a day off it returns the next working day's value, marked "upcoming", without recording it.
CREATE OR REPLACE FUNCTION teacher_staff.todays_value() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = teacher_staff, public AS $f$
DECLARE
  t     date := (now() AT TIME ZONE 'Asia/Dhaka')::date;
  d     date;
  last  institution_value_days%ROWTYPE;
  v     institution_values%ROWTYPE;
  total int;
  show  date;
  upcoming boolean := false;
BEGIN
  SELECT count(*) INTO total FROM institution_values;
  IF total = 0 THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('institution_value_days'));

  SELECT * INTO last FROM institution_value_days WHERE value_date <= t ORDER BY value_date DESC LIMIT 1;
  d := CASE WHEN last.value_date IS NULL THEN t ELSE greatest(last.value_date + 1, t - 200) END;
  WHILE d <= t LOOP
    IF is_working_day('school', d) OR is_working_day('college', d) THEN
      -- a new year starts at the top of the list
      SELECT * INTO v FROM institution_values WHERE position > CASE WHEN extract(year FROM last.value_date) = extract(year FROM d) THEN last.position ELSE -2147483648 END ORDER BY position, id LIMIT 1;
      IF NOT FOUND THEN SELECT * INTO v FROM institution_values ORDER BY position, id LIMIT 1; END IF;
      INSERT INTO institution_value_days VALUES (d, v.id, v.position) RETURNING * INTO last;
    END IF;
    d := d + 1;
  END LOOP;

  IF last.value_date = t THEN
    show := t;
    SELECT * INTO v FROM institution_values WHERE id = last.value_id;
    IF NOT FOUND THEN                                   -- the list was replaced or the value deleted
      SELECT * INTO v FROM institution_values WHERE position >= last.position ORDER BY position, id LIMIT 1;
      IF NOT FOUND THEN SELECT * INTO v FROM institution_values ORDER BY position, id LIMIT 1; END IF;
    END IF;
  ELSE
    upcoming := true;
    SELECT g::date INTO show FROM generate_series(t + 1, t + 60, interval '1 day') g
      WHERE is_working_day('school', g::date) OR is_working_day('college', g::date) ORDER BY g LIMIT 1;
    SELECT * INTO v FROM institution_values WHERE position > CASE WHEN extract(year FROM last.value_date) = extract(year FROM show) THEN last.position ELSE -2147483648 END ORDER BY position, id LIMIT 1;
    IF NOT FOUND THEN SELECT * INTO v FROM institution_values ORDER BY position, id LIMIT 1; END IF;
  END IF;

  RETURN jsonb_build_object('date', show, 'today', t, 'upcoming', upcoming, 'id', v.id, 'title', v.title,
    'title_bn', v.title_bn, 'detail', v.detail, 'total', total,
    'number', (SELECT count(*) FROM institution_values x WHERE (x.position, x.id) <= (v.position, v.id)));
END $f$;
REVOKE ALL ON FUNCTION teacher_staff.todays_value() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION teacher_staff.todays_value() TO service_role;
NOTIFY pgrst, 'reload schema';
