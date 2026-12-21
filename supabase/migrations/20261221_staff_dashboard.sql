-- Dashboard numbers for a TA / admin, for the courses they run.
-- A student's rate counts only classes that ended after they joined the course.
create or replace function public.staff_dashboard()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  r text := coalesce((select role from public.profiles where id = auth.uid()), '');
  result json;
begin
  if r not in ('lecturer', 'admin') then
    raise exception 'Only Teaching Assistants can see this dashboard' using errcode = '42501';
  end if;

  with my_courses as (
    select c.id, c.code, c.title from public.courses c where c.lecturer_id = me
  ),
  held as (
    select s.* from public.sessions s join my_courses c on c.id = s.course_id where s.ends_at < now()
  ),
  per_student as (
    select e.course_id, e.student_id,
           count(h.id) as held,
           count(a.id) as attended
    from public.enrollments e
    join my_courses c on c.id = e.course_id
    left join held h on h.course_id = e.course_id and h.ends_at > e.enrolled_at
    left join public.attendance a on a.session_id = h.id and a.student_id = e.student_id
    group by e.course_id, e.student_id
  ),
  course_rows as (
    select c.id, c.code, c.title,
           (select count(*) from public.enrollments e where e.course_id = c.id) as students,
           (select count(*) from held h where h.course_id = c.id) as sessions_held,
           (select round(100.0 * sum(ps.attended) / nullif(sum(ps.held), 0)) from per_student ps where ps.course_id = c.id) as avg_pct,
           (select count(*) from per_student ps where ps.course_id = c.id and ps.held > 0 and ps.attended * 100 < ps.held * 75) as below75
    from my_courses c
  )
  select json_build_object(
    'totals', json_build_object(
      'courses', (select count(*) from my_courses),
      'students', (select count(distinct e.student_id) from public.enrollments e join my_courses c on c.id = e.course_id),
      'sessions_held', (select count(*) from held),
      'sessions_week', (select count(*) from held where starts_at > now() - interval '7 days'),
      'avg_pct', (select round(100.0 * sum(attended) / nullif(sum(held), 0)) from per_student),
      'below75', (select count(*) from per_student where held > 0 and attended * 100 < held * 75),
      'flagged_week', (select count(*) from public.attendance a join held h on h.id = a.session_id
                        where coalesce(array_length(a.flags, 1), 0) > 0 and h.starts_at > now() - interval '7 days'),
      'face_alerts', (select count(distinct fa.id) from public.face_alerts fa
                       where fa.created_at > now() - interval '30 days'
                         and (fa.session_id in (select s.id from public.sessions s join my_courses c on c.id = s.course_id)
                              or exists (select 1 from public.enrollments e join my_courses c on c.id = e.course_id
                                         where e.student_id in (fa.student_id, fa.matched_student_id))))
    ),
    'courses', coalesce((select json_agg(cr order by cr.code) from course_rows cr), '[]'::json),
    'live', coalesce((select json_agg(x order by x.ends_at) from (
        select s.id as session_id, c.code, s.title, s.venue_name, s.ends_at,
               (select count(*) from public.attendance a where a.session_id = s.id) as present,
               (select count(*) from public.enrollments e where e.course_id = s.course_id) as enrolled
        from public.sessions s join my_courses c on c.id = s.course_id
        where s.starts_at <= now() and s.ends_at >= now()) x), '[]'::json),
    'recent', coalesce((select json_agg(x order by x.starts_at) from (
        select h.id as session_id, h.course_id, c.code, h.title, h.starts_at,
               (select count(*) from public.attendance a where a.session_id = h.id) as present,
               (select count(*) from public.enrollments e where e.course_id = h.course_id and e.enrolled_at < h.ends_at) as enrolled
        from held h join my_courses c on c.id = h.course_id
        order by h.starts_at desc limit 10) x), '[]'::json),
    'at_risk', coalesce((select json_agg(x order by x.pct, x.name) from (
        select p.full_name as name, p.index_number as index, c.code, c.id as course_id, ps.attended, ps.held,
               round(100.0 * ps.attended / ps.held) as pct
        from per_student ps
        join public.profiles p on p.id = ps.student_id
        join my_courses c on c.id = ps.course_id
        where ps.held > 0 and ps.attended * 100 < ps.held * 75
        order by 100.0 * ps.attended / ps.held, p.full_name limit 12) x), '[]'::json)
  ) into result;
  return result;
end $$;

revoke all on function public.staff_dashboard() from public, anon;
grant execute on function public.staff_dashboard() to authenticated;
