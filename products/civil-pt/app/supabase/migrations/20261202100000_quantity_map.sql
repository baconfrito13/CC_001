-- Rastoplan: the quantity map (slice S-06: US-06 criteria 1 to 5).
--
-- Same model as the earlier migrations: the application reaches the map only through SECURITY
-- DEFINER functions whose EXECUTE is granted to `service_role` alone, every function takes the
-- user it acts for (a project, node, sheet or group of somebody else is "not found"), returns
-- jsonb that the app validates with zod (src/lib/data/types.ts) and takes an injectable clock
-- `p_now` where time matters.
--
--   get_project_map     the chapters and articles of a project and every group of its processed
--                       sheets, with where each group was assigned (the page and the export);
--   create_map_node     a chapter, or an article under a chapter;
--   update_map_node     code, designation, unit and thickness of a node;
--   delete_map_node     a chapter (with its articles) or an article; its groups become free;
--   assign_group        put a confirmed group in an article, move it, or take it out;
--   record_map_export   one row per Excel file produced (the north-star metric).
--
-- The quantities are never stored: they are computed from the confirmed groups
-- (src/lib/map/quantities.ts), so a review that changes a group changes the map at once.
-- A group is in at most one article (`sheet_groups.article_id`). The tables, their columns and
-- the trigger that keeps an article inside the group's own project come from the init migration.

-- ---------------------------------------------------------------------------------------
-- What the browser may learn about a node
-- ---------------------------------------------------------------------------------------

create function public.map_node_json(n public.map_nodes) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', n.id,
    'parent_id', n.parent_id,
    'kind', n.kind,
    'code', coalesce(n.code, ''),
    'title', n.title,
    'unit', n.unit,
    'thickness_m', n.thickness_m,
    'sort_order', n.sort_order
  )
$$;

-- ---------------------------------------------------------------------------------------
-- The map of a project
-- ---------------------------------------------------------------------------------------

-- Null when the project is not the user's. The groups are those of the sheets that are `ready`
-- and were not given back; "Grupo n" (`group_no`) is the position in the order of
-- `list_sheet_groups`, so it is the number the review page shows. Documents come in the order
-- they were uploaded, then pages, then groups.
create function public.get_project_map(p_user uuid, p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.projects p where p.id = p_project and p.user_id = p_user
  ) then
    return null;
  end if;
  return jsonb_build_object(
    'nodes', coalesce((
      select jsonb_agg(public.map_node_json(n) order by n.sort_order, n.created_at, n.id)
      from public.map_nodes n
      where n.project_id = p_project and n.user_id = p_user
    ), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', x.id,
          'sheet_id', s.id,
          'document_id', d.id,
          'file_name', d.file_name,
          'page_no', s.page_no,
          'group_no', x.group_no,
          'kind', x.kind,
          'stroke', x.stroke,
          'fill', x.fill,
          'element_count', x.element_count,
          'area_m2', x.area_m2,
          'perimeter_m', x.perimeter_m,
          'length_m', x.length_m,
          'review_state', x.review_state,
          'article_id', x.article_id,
          'needs_recalc', s.needs_recalc
        )
        order by d.created_at, d.id, s.page_no, x.group_no
      )
      from (
        select g.*,
               row_number() over (
                 partition by g.sheet_id order by g.kind, g.element_count desc, g.style_key
               ) as group_no
        from public.sheet_groups g
        where g.user_id = p_user
          and g.sheet_id in (select s2.id from public.sheets s2 where s2.project_id = p_project)
      ) x
      join public.sheets s on s.id = x.sheet_id
      join public.documents d on d.id = s.document_id
      where s.status = 'ready' and s.credit_returned_at is null
    ), '[]'::jsonb)
  );
end
$$;

-- ---------------------------------------------------------------------------------------
-- Chapters and articles
-- ---------------------------------------------------------------------------------------

-- The rules every node follows, checked here as well as in the application (the application is
-- the first line; a function that trusted it would be one bug away from a broken map):
--   * a chapter has no parent, no unit and no thickness;
--   * an article is under a chapter of the same project, has a unit (m, m2, m3) and, only when
--     the unit is m3, a thickness above 0 and up to 100 m (kept to three decimals);
--   * the code has at most 24 characters and the title at most 200;
--   * a project holds at most 500 nodes.
-- Creating locks the project row (without blocking the foreign keys of other inserts), so the
-- limit and the order of the siblings hold when two requests arrive together.
create function public.create_map_node(
  p_user uuid, p_project uuid, p_kind text, p_parent uuid, p_code text, p_title text,
  p_unit text, p_thickness numeric, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_parent public.map_nodes;
  v_unit text;
  v_thickness numeric;
  v_order integer;
  v_node public.map_nodes;
begin
  if p_kind is null or p_kind not in ('chapter', 'article') then
    raise exception 'invalid_node_kind' using errcode = '22023';
  end if;
  if length(coalesce(p_code, '')) > 24 or length(coalesce(p_title, '')) > 200 then
    raise exception 'invalid_node_text' using errcode = '22023';
  end if;

  perform 1 from public.projects p
  where p.id = p_project and p.user_id = p_user
  for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if p_kind = 'chapter' then
    if p_parent is not null then
      return jsonb_build_object('ok', false, 'reason', 'parent_invalid');
    end if;
    v_unit := null;
    v_thickness := null;
  else
    select * into v_parent from public.map_nodes n
    where n.id = p_parent and n.project_id = p_project and n.user_id = p_user
      and n.kind = 'chapter';
    if not found then
      return jsonb_build_object('ok', false, 'reason', 'parent_invalid');
    end if;
    if p_unit is null or p_unit not in ('m', 'm2', 'm3') then
      raise exception 'invalid_unit' using errcode = '22023';
    end if;
    v_unit := p_unit;
    if p_unit = 'm3' then
      if p_thickness is null or p_thickness <= 0 or p_thickness > 100 then
        raise exception 'invalid_thickness' using errcode = '22023';
      end if;
      v_thickness := round(p_thickness, 3);
    else
      v_thickness := null;
    end if;
  end if;

  if (select count(*) from public.map_nodes n where n.project_id = p_project) >= 500 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;

  select coalesce(max(n.sort_order), 0) + 1 into v_order
  from public.map_nodes n
  where n.project_id = p_project and n.parent_id is not distinct from p_parent;

  insert into public.map_nodes
    (project_id, user_id, parent_id, kind, code, title, unit, thickness_m, sort_order, created_at)
  values
    (p_project, p_user, p_parent, p_kind, coalesce(p_code, ''), coalesce(p_title, ''),
     v_unit, v_thickness, v_order, p_now)
  returning * into v_node;
  return jsonb_build_object('ok', true, 'node', public.map_node_json(v_node));
end
$$;

-- Replaces the four editable fields. A line (a group of kind `length`) is measured in metres
-- only, so an article that holds one cannot become m2 or m3 (`incompatible_groups`).
create function public.update_map_node(
  p_user uuid, p_project uuid, p_node uuid, p_code text, p_title text,
  p_unit text, p_thickness numeric
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_node public.map_nodes;
  v_unit text;
  v_thickness numeric;
begin
  if length(coalesce(p_code, '')) > 24 or length(coalesce(p_title, '')) > 200 then
    raise exception 'invalid_node_text' using errcode = '22023';
  end if;
  select * into v_node from public.map_nodes n
  where n.id = p_node and n.project_id = p_project and n.user_id = p_user
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_node.kind = 'chapter' then
    v_unit := null;
    v_thickness := null;
  else
    if p_unit is null or p_unit not in ('m', 'm2', 'm3') then
      raise exception 'invalid_unit' using errcode = '22023';
    end if;
    v_unit := p_unit;
    if p_unit = 'm3' then
      if p_thickness is null or p_thickness <= 0 or p_thickness > 100 then
        raise exception 'invalid_thickness' using errcode = '22023';
      end if;
      v_thickness := round(p_thickness, 3);
    else
      v_thickness := null;
    end if;
    if p_unit <> 'm' and exists (
      select 1 from public.sheet_groups g where g.article_id = p_node and g.kind = 'length'
    ) then
      return jsonb_build_object('ok', false, 'reason', 'incompatible_groups');
    end if;
  end if;

  update public.map_nodes
     set code = coalesce(p_code, ''), title = coalesce(p_title, ''),
         unit = v_unit, thickness_m = v_thickness
   where id = p_node
  returning * into v_node;
  return jsonb_build_object('ok', true, 'node', public.map_node_json(v_node));
end
$$;

-- A chapter takes its articles along (the foreign key cascades) and every group assigned to
-- any of them becomes free again (`article_id` goes back to null): the groups and their review
-- are never lost. Answers how many articles and groups were affected.
create function public.delete_map_node(p_user uuid, p_project uuid, p_node uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_node public.map_nodes;
  v_articles integer;
  v_unassigned integer;
begin
  select * into v_node from public.map_nodes n
  where n.id = p_node and n.project_id = p_project and n.user_id = p_user
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_node.kind = 'chapter' then
    select count(*) into v_articles from public.map_nodes n where n.parent_id = p_node;
  else
    v_articles := 1;
  end if;
  select count(*) into v_unassigned from public.sheet_groups g
  where g.article_id = p_node
     or g.article_id in (select n.id from public.map_nodes n where n.parent_id = p_node);

  delete from public.map_nodes where id = p_node;
  return jsonb_build_object('ok', true, 'articles', v_articles, 'unassigned', v_unassigned);
end
$$;

-- ---------------------------------------------------------------------------------------
-- Put a group in an article
-- ---------------------------------------------------------------------------------------

-- Locks the sheet first, then the group, then (shared) the article: the same order as the review
-- functions (sheet, then group), so a rejection and an assignment of the same group queue behind
-- each other and the group is still confirmed when it is put in. Taking a group out of the map
-- (p_article null) is always allowed.
--
-- Only a group the person confirmed goes in (`not_confirmed`), from a sheet that is `ready` and
-- was not given back (`not_assignable`); a line only goes in an article in metres
-- (`incompatible_unit`); the article must be one of the sheet's own project (`article_not_found`
-- otherwise: another project's article is the same as one that does not exist). Choosing the
-- article the group is already in changes nothing (`changed` false: no event for it).
create function public.assign_group(
  p_user uuid, p_sheet uuid, p_group uuid, p_article uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sheet public.sheets;
  v_group public.sheet_groups;
  v_article public.map_nodes;
  v_previous uuid;
begin
  select * into v_sheet from public.sheets s
  where s.id = p_sheet and s.user_id = p_user
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select * into v_group from public.sheet_groups g
  where g.id = p_group and g.sheet_id = p_sheet and g.user_id = p_user
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  v_previous := v_group.article_id;

  if p_article is null then
    if v_previous is not null then
      update public.sheet_groups set article_id = null where id = p_group;
    end if;
    return jsonb_build_object(
      'ok', true, 'changed', v_previous is not null,
      'previous_article_id', v_previous, 'article', null);
  end if;

  select * into v_article from public.map_nodes n
  where n.id = p_article and n.project_id = v_sheet.project_id and n.user_id = p_user
    and n.kind = 'article'
  for share;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'article_not_found');
  end if;
  if v_sheet.status <> 'ready' or v_sheet.credit_returned_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'not_assignable');
  end if;
  if v_group.review_state <> 'confirmed' then
    return jsonb_build_object('ok', false, 'reason', 'not_confirmed');
  end if;
  if v_group.kind = 'length' and v_article.unit is distinct from 'm' then
    return jsonb_build_object('ok', false, 'reason', 'incompatible_unit');
  end if;

  if v_previous is distinct from p_article then
    update public.sheet_groups set article_id = p_article where id = p_group;
  end if;
  return jsonb_build_object(
    'ok', true,
    'changed', v_previous is distinct from p_article,
    'previous_article_id', v_previous,
    'article', jsonb_build_object(
      'unit', v_article.unit,
      'has_thickness', v_article.thickness_m is not null)
  );
end
$$;

-- ---------------------------------------------------------------------------------------
-- The export record
-- ---------------------------------------------------------------------------------------

-- One row per file produced: "paying companies with a map exported in 30 days" counts these.
create function public.record_map_export(
  p_user uuid, p_project uuid, p_articles integer, p_chapters integer,
  p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_articles is null or p_articles < 0 or p_chapters is null or p_chapters < 0 then
    raise exception 'invalid_counts' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.projects p where p.id = p_project and p.user_id = p_user
  ) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  insert into public.map_exports (project_id, user_id, articles, chapters, created_at)
  values (p_project, p_user, p_articles, p_chapters, p_now);
  return jsonb_build_object('ok', true);
end
$$;

-- ---------------------------------------------------------------------------------------
-- Function privileges: service_role only
-- ---------------------------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.get_project_map(uuid, uuid),
  public.create_map_node(uuid, uuid, text, uuid, text, text, text, numeric, timestamptz),
  public.update_map_node(uuid, uuid, uuid, text, text, text, numeric),
  public.delete_map_node(uuid, uuid, uuid),
  public.assign_group(uuid, uuid, uuid, uuid),
  public.record_map_export(uuid, uuid, integer, integer, timestamptz)
  to service_role;
