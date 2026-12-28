-- L'imposteur : salles en ligne (Supabase). À coller en entier dans SQL Editor, puis Run.
-- Relançable sans risque : les salles restent ouvertes, seule une manche en cours est arrêtée.
--
-- Tout est rangé dans le schéma privé « imposteur » : les navigateurs n'y ont aucun accès direct.
-- Ils passent uniquement par les fonctions public.imposteur_*, qui ne renvoient à chacun que ce
-- qu'il a le droit de voir (sa propre carte, jamais celle des autres pendant la manche).
--
-- Une manche s'adapte au nombre de joueurs, de 2 à 20. Trois formes :
--   duo        Personnage ou Lieu à 2 : même carte ou deux cartes proches, chacun donne son avis.
--   imposteur  Personnage ou Lieu à partir de 3 : voir nb_imposteurs() et groupe().
--   duel       Plus fort que : on choisit un personnage, tous ceux qui sont encore cachés se comparent à lui.
-- La manche avance dès que plus personne n'est attendu : voir attendus(), etape() et suite().

create schema if not exists imposteur;
revoke all on schema imposteur from public, anon, authenticated;

create table if not exists imposteur.salles (
  code      text primary key,
  mode      text not null default 'personnage', -- personnage, lieu, duel
  regle     text not null default 'ignore',     -- ignore, sait, sans (ce que l'imposteur sait et reçoit)
  tours     int  not null default 2,
  reglages  jsonb not null default '{}',   -- animés cochés, pour les réafficher
  paquet    jsonb not null default '[]',   -- pioche envoyée au lancement de la partie
  sorties   int[] not null default '{}',   -- numéros déjà tirés
  phase     text not null default 'salon', -- salon, tour, reponse, vote, chance, avis, duel, duel_reponse, fin
  m         jsonb not null default '{}',   -- manche en cours
  manche    int  not null default 0,
  info      text not null default '',
  maj       timestamptz not null default now()
);
create table if not exists imposteur.joueurs (
  id     bigint generated always as identity primary key,
  salle  text not null references imposteur.salles(code) on delete cascade,
  jeton  uuid not null default gen_random_uuid() unique,
  nom    text not null,
  score  int  not null default 0,
  vu     timestamptz not null default now()
);
create index if not exists joueurs_salle on imposteur.joueurs(salle);
create table if not exists imposteur.messages (
  id     bigint generated always as identity primary key,
  salle  text not null references imposteur.salles(code) on delete cascade,
  nom    text not null,
  texte  text not null
);
create index if not exists messages_salle on imposteur.messages(salle, id);
alter table imposteur.salles enable row level security;
alter table imposteur.joueurs enable row level security;
alter table imposteur.messages enable row level security;

-- Les fonctions sont recréées à chaque fois, pour qu'aucune ancienne version ne reste.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'imposteur' or (n.nspname = 'public' and p.proname like 'imposteur\_%') loop
    execute format('drop function %s', f);
  end loop;
end $$;
update imposteur.salles set phase = 'salon', m = '{}', info = 'Le jeu vient d''être mis à jour : relancez une manche.' where phase <> 'salon';

/* ---------- Outils internes ---------- */

create function imposteur.propre(p text, p_max int) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(coalesce(p, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), p_max);
$$;

-- Comparaison tolérante : majuscules, accents, ponctuation.
create function imposteur.simple(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(translate(lower(coalesce(p, '')), 'àâäáãéèêëíîïìóôöòõúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', '', 'g');
$$;

-- « Kakashi Hatake » compte pour « Kakashi », « Todoroki » pour « Shoto Todoroki ».
create function imposteur.pareil(p_essai text, p_mot text) returns boolean
language sql immutable set search_path = '' as $$
  select a <> '' and b <> '' and (a = b or (length(b) >= 4 and position(b in a) > 0) or (length(a) >= 4 and position(a in b) > 0))
  from (select imposteur.simple(p_essai) a, imposteur.simple(p_mot) b) t;
$$;

create function imposteur.ids(p jsonb) returns bigint[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(x::bigint order by i), '{}') from jsonb_array_elements_text(coalesce(p, '[]')) with ordinality t(x, i);
$$;

-- 1 imposteur jusqu'à 6 joueurs, puis un de plus tous les 5 joueurs (2 à partir de 7, 3 à partir de 12, 4 à partir de 17).
create function imposteur.nb_imposteurs(n int) returns int
language sql immutable set search_path = '' as $$ select (n + 3) / 5; $$;

-- Ceux qui jouent en même temps à cette étape. Un tour compte 4 étapes au plus : à partir de 5 joueurs,
-- on joue par petits groupes, et une manche ne dure pas plus longtemps à 20 qu'à 4.
create function imposteur.groupe(p_ordre jsonb, p_rang int) returns bigint[]
language sql immutable set search_path = '' as $$
  select array_agg(id order by i)
  from (select x::bigint as id, i - 1 as i, count(*) over () as n from jsonb_array_elements_text(p_ordre) with ordinality t(x, i)) o
  where i * least(n, 4) / n = p_rang % least(n, 4);
$$;

-- Le joueur derrière un jeton, et la salle verrouillée le temps de l'action.
create function imposteur.entrer(p_code text, p_jeton uuid, out s imposteur.salles, out j imposteur.joueurs)
language plpgsql set search_path = '' as $$
begin
  select * into s from imposteur.salles where code = upper(p_code) for update;
  if not found then raise exception 'SALLE_INCONNUE'; end if;
  select * into j from imposteur.joueurs where salle = s.code and jeton = p_jeton;
  if not found then raise exception 'JOUEUR_INCONNU'; end if;
end $$;

-- L'hôte est le plus ancien joueur encore connecté : s'il part, le suivant prend le relais.
create function imposteur.hote(p_code text) returns bigint
language sql stable set search_path = '' as $$
  select id from imposteur.joueurs where salle = p_code order by (vu > now() - interval '40 seconds') desc, id limit 1;
$$;

create function imposteur.touche(p_code text) returns void
language sql set search_path = '' as $$ update imposteur.salles set maj = now() where code = p_code; $$;

create function imposteur.marquer(p_ids bigint[], p int) returns void
language sql set search_path = '' as $$ update imposteur.joueurs set score = score + p where id = any(p_ids); $$;

create function imposteur.annuler(p_code text, p_info text) returns void
language sql set search_path = '' as $$ update imposteur.salles set phase = 'salon', m = '{}', info = p_info, maj = now() where code = p_code; $$;

-- Plus fort que : ceux dont le personnage n'a pas encore été trouvé.
create function imposteur.caches(d jsonb) returns bigint[]
language sql immutable set search_path = '' as $$ select array(select x from unnest(imposteur.ids(d->'ordre')) x where not d->'trouves' ? x::text); $$;

/* ---------- Avancement d'une manche ---------- */

-- Les joueurs, encore présents dans la salle, dont on attend quelque chose. Vide : on passe à l'étape suivante.
create function imposteur.attendus(s imposteur.salles) returns bigint[]
language plpgsql stable set search_path = '' as $$
declare d jsonb := s.m; l bigint[];
begin
  l := case s.phase
    when 'tour' then array(select x from unnest(imposteur.groupe(d->'ordre', (d->>'rang')::int)) x where not d->'attente' ? x::text)
    when 'reponse' then array(select distinct (q->>'a')::bigint from jsonb_array_elements(d->'questions') q where not d->'attente' ? (q->>'de'))
    when 'vote' then array(select x from unnest(imposteur.ids(d->'ordre')) x
      where jsonb_array_length(coalesce(d->'votes'->x::text, '[]')) < jsonb_array_length(d->'imposteurs'))
    when 'chance' then array(select x from unnest(imposteur.ids(d->'demasques')) x where not d->'essais' ? x::text)
    when 'avis' then array(select x from unnest(imposteur.ids(d->'ordre')) x where not d->'avis' ? x::text)
    when 'duel' then array[(d->>'joueur')::bigint]
    when 'duel_reponse' then array(select x from unnest(imposteur.caches(d)) x where not d->'attente' ? x::text and x <> (d->'question'->>'de')::bigint)
    else '{}' end;
  return array(select x from unnest(l) x where exists (select 1 from imposteur.joueurs where id = x and salle = s.code));
end $$;

-- Fin d'une manche « duo » ou « imposteur » : points, puis tout est révélé.
create function imposteur.conclure(p_code text) returns void
language plpgsql set search_path = '' as $$
declare s imposteur.salles; d jsonb; o bigint[]; x bigint; a jsonb; tous jsonb; imps bigint[]; pris bigint[]; malins bigint[]; juste boolean; trouve boolean;
begin
  select * into s from imposteur.salles where code = p_code;
  d := s.m; o := imposteur.ids(d->'ordre');
  if d->>'forme' = 'duo' then
    -- 1 point pour avoir senti juste, 1 de plus pour avoir trouvé la carte de l'autre.
    tous := d->'avis';
    foreach x in array o loop
      a := tous->x::text;
      continue when a is null;
      juste := a->'meme' = d->'meme';
      trouve := juste and not (d->>'meme')::boolean and imposteur.pareil(a->>'essai', d->'cartes'->(case when x = o[1] then o[2] else o[1] end)::text->>0);
      perform imposteur.marquer(array[x], juste::int + trouve::int);
      tous := jsonb_set(tous, array[x::text], a || jsonb_build_object('trouve', trouve));
    end loop;
    d := d || jsonb_build_object('avis', tous);
  else
    -- Imposteur jamais démasqué : 2 points. Démasqué mais il devine : 1 point. Sinon : 1 point pour chacun des autres.
    imps := imposteur.ids(d->'imposteurs'); pris := imposteur.ids(d->'demasques');
    malins := array(select q from unnest(pris) q where imposteur.pareil(d->'essais'->>q::text, d->'commun'->>0));
    perform imposteur.marquer(array(select q from unnest(imps) q where q <> all(pris)), 2);
    perform imposteur.marquer(malins, 1);
    perform imposteur.marquer(array(select q from unnest(o) q where q <> all(imps)), cardinality(pris) - cardinality(malins));
    d := d || jsonb_build_object('devines', to_jsonb(malins));
  end if;
  update imposteur.salles set phase = 'fin', maj = now(), m = d where code = p_code;
end $$;

-- Plus fort que : au joueur suivant dans l'ordre, parmi ceux qui sont encore là.
create function imposteur.duel_suivant(p_code text) returns void
language plpgsql set search_path = '' as $$
declare s imposteur.salles; o bigint[]; i int; q bigint;
begin
  select * into s from imposteur.salles where code = p_code;
  o := imposteur.ids(s.m->'ordre'); i := array_position(o, (s.m->>'joueur')::bigint);
  select x into q from unnest(o) with ordinality t(x, k) where exists (select 1 from imposteur.joueurs where id = x) order by k <= i, k limit 1;
  update imposteur.salles set phase = 'duel', maj = now(),
    m = (s.m - 'question') || jsonb_build_object('joueur', q, 'rang', (s.m->>'rang')::int + 1, 'attente', '{}'::jsonb) where code = p_code;
end $$;

-- Plus fort que : la manche s'arrête quand il ne reste qu'un personnage caché. Au-delà de 2 joueurs, il vaut 1 point.
create function imposteur.duel_fini(p_code text) returns boolean
language plpgsql set search_path = '' as $$
declare s imposteur.salles; reste bigint[];
begin
  select * into s from imposteur.salles where code = p_code;
  reste := imposteur.caches(s.m);
  if cardinality(reste) > 1 then return false; end if;
  if jsonb_array_length(s.m->'ordre') > 2 then perform imposteur.marquer(reste, 1); end if;
  update imposteur.salles set phase = 'fin', maj = now(), m = (s.m - 'question') || jsonb_build_object('gagnant', reste[1]) where code = p_code;
  return true;
end $$;

-- Passe à l'étape suivante avec ce qui a été envoyé, même s'il manque quelqu'un.
create function imposteur.etape(p_code text) returns void
language plpgsql set search_path = '' as $$
declare s imposteur.salles; d jsonb; l jsonb; r int; k int;
begin
  select * into s from imposteur.salles where code = p_code;
  d := s.m; r := (d->>'rang')::int;

  if s.phase in ('tour', 'reponse') then
    if s.phase = 'tour' and d->>'mode' = 'lieu' then
      -- Les questions du groupe sont posées ensemble, puis on attend les réponses.
      select coalesce(jsonb_agg(jsonb_build_object('de', x) || (d->'attente'->x::text)), '[]') into l
        from unnest(imposteur.groupe(d->'ordre', r)) x where d->'attente' ? x::text;
      if l <> '[]' then
        update imposteur.salles set phase = 'reponse', maj = now(), m = d || jsonb_build_object('questions', l, 'attente', '{}'::jsonb) where code = p_code;
        return;
      end if;
    elsif s.phase = 'tour' then
      select coalesce(jsonb_agg(jsonb_build_object('de', x, 'texte', d->'attente'->x::text)), '[]') into l
        from unnest(imposteur.groupe(d->'ordre', r)) x where d->'attente' ? x::text;
    else
      select jsonb_agg(q || jsonb_build_object('oui', d->'attente'->(q->>'de'))) into l from jsonb_array_elements(d->'questions') q;
    end if;
    r := r + 1;
    update imposteur.salles set maj = now(),
      phase = case when r < least(jsonb_array_length(d->'ordre'), 4) * s.tours then 'tour' when d->>'forme' = 'duo' then 'avis' else 'vote' end,
      m = (d - 'questions') || jsonb_build_object('rang', r, 'attente', '{}'::jsonb, 'dits', (d->'dits') || l) where code = p_code;

  elsif s.phase = 'vote' then
    -- Avec k imposteurs, chacun désigne k joueurs et les k plus désignés sont accusés. Une égalité à la limite sauve les ex æquo.
    k := jsonb_array_length(d->'imposteurs');
    with voix as (select x::bigint as qui, count(*) as nb from jsonb_each(d->'votes') v, jsonb_array_elements_text(v.value) x group by 1)
    select coalesce(jsonb_agg(qui order by qui), '[]') into l from voix
      where nb > coalesce((select nb from voix order by nb desc offset k limit 1), 0) and d->'imposteurs' @> to_jsonb(qui);
    update imposteur.salles set phase = 'chance', maj = now(), m = d || jsonb_build_object('demasques', l) where code = p_code;
    if l = '[]' then perform imposteur.conclure(p_code); end if;

  elsif s.phase in ('chance', 'avis') then perform imposteur.conclure(p_code);

  elsif s.phase = 'duel_reponse' then
    -- Les réponses arrivent ensemble, pour que personne ne se règle sur les autres.
    select coalesce(jsonb_agg(jsonb_build_object('rang', r, 'de', d->'question'->'de', 'a', x, 'nom', d->'question'->'nom', 'rep', d->'attente'->x::text)), '[]') into l
      from unnest(imposteur.caches(d)) x where d->'attente' ? x::text;
    update imposteur.salles set m = d || jsonb_build_object('dits', (d->'dits') || l) where code = p_code;
    perform imposteur.duel_suivant(p_code);

  elsif s.phase = 'duel' then perform imposteur.duel_suivant(p_code);
  end if;
end $$;

-- Avance tant que plus personne n'est attendu (tout le monde a joué, ou les derniers attendus sont partis).
create function imposteur.suite(p_code text) returns void
language plpgsql set search_path = '' as $$
declare s imposteur.salles;
begin
  for i in 1..100 loop
    select * into s from imposteur.salles where code = p_code;
    exit when s.phase in ('salon', 'fin') or cardinality(imposteur.attendus(s)) > 0;
    perform imposteur.etape(p_code);
  end loop;
end $$;

/* ---------- Entrer dans une salle, la lire, la régler ---------- */

create function public.imposteur_creer(p_nom text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text; j imposteur.joueurs; qui text := imposteur.propre(p_nom, 16);
begin
  if qui = '' then raise exception 'NOM_VIDE'; end if;
  delete from imposteur.salles where maj < now() - interval '12 hours';
  if (select count(*) from imposteur.salles) >= 300 then raise exception 'TROP_DE_SALLES'; end if;
  loop
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 24)::int, 1), '') into c from generate_series(1, 5);
    begin insert into imposteur.salles(code) values (c); exit;
    exception when unique_violation then null; end;
  end loop;
  insert into imposteur.joueurs(salle, nom) values (c, qui) returning * into j;
  return jsonb_build_object('proto', 3, 'code', c, 'jeton', j.jeton);
end $$;

create function public.imposteur_rejoindre(p_code text, p_nom text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s imposteur.salles; j imposteur.joueurs; base text := imposteur.propre(p_nom, 16); qui text; k int := 2;
begin
  if base = '' then raise exception 'NOM_VIDE'; end if;
  select * into s from imposteur.salles where code = upper(btrim(p_code)) for update;
  if not found then raise exception 'SALLE_INCONNUE'; end if;
  if (select count(*) from imposteur.joueurs where salle = s.code) >= 20 then raise exception 'SALLE_PLEINE'; end if;
  qui := base;
  while exists (select 1 from imposteur.joueurs where salle = s.code and lower(nom) = lower(qui)) loop
    qui := left(base, 13) || ' ' || k; k := k + 1;
  end loop;
  insert into imposteur.joueurs(salle, nom) values (s.code, qui) returning * into j;
  perform imposteur.touche(s.code);
  return jsonb_build_object('proto', 3, 'code', s.code, 'jeton', j.jeton);
end $$;

-- L'état de la salle vu par un joueur. p_h : empreinte du dernier état reçu, pour ne rien renvoyer si rien n'a changé.
create function public.imposteur_voir(p_code text, p_jeton uuid, p_h text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s imposteur.salles; j imposteur.joueurs; d jsonb; r jsonb; h text; moi text; dedans boolean; fini boolean; imp boolean; pris boolean;
begin
  select * into s from imposteur.salles where code = upper(p_code);
  if not found then raise exception 'SALLE_INCONNUE'; end if;
  select * into j from imposteur.joueurs where salle = s.code and jeton = p_jeton;
  if not found then raise exception 'JOUEUR_INCONNU'; end if;
  if j.vu < now() - interval '10 seconds' then update imposteur.joueurs set vu = now() where id = j.id; end if;

  r := jsonb_build_object('proto', 3, 'code', s.code, 'moi', j.id, 'hote', imposteur.hote(s.code), 'mode', s.mode, 'regle', s.regle,
    'tours', s.tours, 'reglages', s.reglages, 'phase', s.phase, 'manche', s.manche, 'info', s.info,
    'joueurs', (select jsonb_agg(jsonb_build_object('id', id, 'nom', nom, 'score', score, 'la', id = j.id or vu > now() - interval '40 seconds') order by id)
                from imposteur.joueurs where salle = s.code),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('nom', nom, 'texte', texte) order by id), '[]')
                 from (select * from imposteur.messages where salle = s.code order by id desc limit 40) t));

  if s.phase <> 'salon' then
    d := s.m; moi := j.id::text; dedans := d->'ordre' @> to_jsonb(j.id); fini := s.phase = 'fin';
    r := r || jsonb_build_object('forme', d->'forme', 'mode_manche', d->'mode', 'ordre', d->'ordre', 'noms', d->'noms', 'rang', d->'rang', 'dits', d->'dits',
      'dedans', dedans, 'attendus', to_jsonb(imposteur.attendus(s)));
    if d->>'forme' = 'duel' then
      r := r || jsonb_build_object('anime', d->'anime', 'persos', d->'persos', 'doubles', d->'doubles', 'mien', d->'caches'->moi, 'trouves', d->'trouves',
        'joueur', d->'joueur', 'question', d->'question', 'ma_reponse', d->'attente'->moi);
      if fini then r := r || jsonb_build_object('caches', d->'caches', 'gagnant', d->'gagnant', 'arret', d->'arret'); end if;
    else
      imp := coalesce(d->'imposteurs' @> to_jsonb(j.id), false); pris := coalesce(d->'demasques' @> to_jsonb(j.id), false);
      r := r || jsonb_build_object('nb_imposteurs', jsonb_array_length(coalesce(d->'imposteurs', '[]')),
        'carte', case when dedans then jsonb_build_object('mot', d->'cartes'->moi, 'averti', imp and (d->>'regle' <> 'ignore' or pris or fini)) end,
        'mon_vote', d->'votes'->moi, 'mon_avis', d->'avis'->moi, 'mon_essai', d->'essais'->moi);
      if s.phase = 'tour' then r := r || jsonb_build_object('mon_envoi', d->'attente'->moi); end if;
      if s.phase = 'reponse' then
        r := r || jsonb_build_object('questions', d->'questions', 'mes_reponses',
          (select coalesce(jsonb_object_agg(q->>'de', d->'attente'->(q->>'de')), '{}') from jsonb_array_elements(d->'questions') q
           where q->'a' = to_jsonb(j.id) and d->'attente' ? (q->>'de')));
      end if;
      if s.phase in ('chance', 'fin') then r := r || jsonb_build_object('demasques', d->'demasques'); end if;
      if fini then r := r || jsonb_build_object('imposteurs', d->'imposteurs', 'devines', d->'devines', 'essais', d->'essais', 'votes', d->'votes',
        'avis', d->'avis', 'meme', d->'meme', 'cartes', d->'cartes', 'commun', d->'commun', 'autre', d->'autre', 'points_communs', d->'c'); end if;
    end if;
  end if;
  h := md5(r::text);
  if h = p_h then return jsonb_build_object('h', h); end if;
  return r || jsonb_build_object('h', h);
end $$;

create function public.imposteur_regler(p_code text, p_jeton uuid, p_mode text, p_regle text, p_tours int, p_reglages jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
  if s.phase not in ('salon', 'fin') or p_mode not in ('personnage', 'lieu', 'duel') or p_regle not in ('ignore', 'sait', 'sans')
     or p_tours not between 1 and 5 or length(p_reglages::text) > 3000 then raise exception 'REFUSE'; end if;
  update imposteur.salles set mode = p_mode, regle = p_regle, tours = p_tours, reglages = p_reglages, maj = now() where code = s.code;
end $$;

/* ---------- Jouer ---------- */

-- Le tirage est fait ici : même l'hôte ne le connaît pas. p_paquet :
--   Personnage, Lieu : [{"a": [nom, animé, image], "b": [...], "c": points communs}, ...]
--   Plus fort que    : [{"g": animé, "p": [[nom, animé, image], ...]}, ...]
create function public.imposteur_lancer(p_code text, p_jeton uuid, p_paquet jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; o bigint[]; imps bigint[]; n int; tirage int; saut int; permis int[]; dejas int[];
  p jsonb; x jsonb; y jsonb; d jsonb; meme boolean; doubles boolean := false;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
  if s.phase not in ('salon', 'fin') then raise exception 'REFUSE'; end if;
  if jsonb_typeof(p_paquet) is distinct from 'array' or length(p_paquet::text) > 200000 then raise exception 'PAQUET'; end if;
  select array_agg(id order by random()) into o from imposteur.joueurs where salle = s.code and vu > now() - interval '40 seconds';
  n := coalesce(cardinality(o), 0);
  if n < 2 then raise exception 'DEUX_JOUEURS'; end if;

  -- Plus fort que : il faut un personnage différent par joueur, et deux de plus pour garder le doute jusqu'au bout.
  -- Si aucun animé coché n'en a assez, plusieurs joueurs peuvent recevoir le même.
  permis := array(select g from generate_series(0, jsonb_array_length(p_paquet) - 1) g where s.mode <> 'duel' or jsonb_array_length(p_paquet->g->'p') >= n + 2);
  if cardinality(permis) = 0 and s.mode = 'duel' then
    doubles := true;
    permis := array(select g from generate_series(0, jsonb_array_length(p_paquet) - 1) g where jsonb_array_length(p_paquet->g->'p') >= 4);
  end if;
  if cardinality(permis) = 0 then raise exception 'PAQUET'; end if;
  dejas := case when s.paquet = p_paquet then s.sorties else '{}' end;
  select g into tirage from unnest(permis) g where g <> all(dejas) order by random() limit 1;
  if tirage is null then
    dejas := '{}';
    select g into tirage from unnest(permis) g order by random() limit 1;
  end if;
  p := p_paquet->tirage;

  if s.mode = 'duel' then
    -- Le premier à jouer change à chaque manche.
    o := array(select q from unnest(o) q order by q);
    o := o[s.manche % n + 1:] || o[:s.manche % n];
    if doubles then
      select jsonb_object_agg(q::text, p->'p'->(floor(random() * jsonb_array_length(p->'p'))::int)) into x from unnest(o) q;
    else
      select jsonb_object_agg(q::text, value) into x
        from unnest(o) with ordinality a(q, k) join (select value, row_number() over (order by random()) as k from jsonb_array_elements(p->'p')) b using (k);
    end if;
    if exists (select 1 from jsonb_each(x) where jsonb_typeof(value) <> 'array' or value->>0 is null) then raise exception 'PAQUET'; end if;
    d := jsonb_build_object('forme', 'duel', 'anime', p->'g', 'persos', p->'p', 'doubles', doubles, 'caches', x, 'trouves', '{}'::jsonb, 'joueur', o[1]);
  else
    if jsonb_typeof(p->'a') is distinct from 'array' or jsonb_typeof(p->'b') is distinct from 'array' then raise exception 'PAQUET'; end if;
    x := p->'a'; y := p->'b';
    if (s.mode = 'personnage' or n = 2) and random() < 0.5 then x := p->'b'; y := p->'a'; end if;
    if n = 2 then
      meme := random() < 0.5;
      d := jsonb_build_object('forme', 'duo', 'meme', meme, 'cartes', jsonb_build_object(o[1]::text, x, o[2]::text, case when meme then x else y end),
        'c', p->'c', 'avis', '{}'::jsonb);
    else
      -- Sans carte, un imposteur ne peut pas ouvrir la manche : il n'est jamais dans le premier groupe.
      saut := case when s.regle = 'sans' then cardinality(imposteur.groupe(to_jsonb(o), 0)) else 0 end;
      imps := array(select q from unnest(o[saut + 1:]) q order by random() limit imposteur.nb_imposteurs(n));
      if s.regle = 'sans' then y := 'null'; end if;
      d := jsonb_build_object('forme', 'imposteur', 'imposteurs', to_jsonb(imps), 'commun', x, 'autre', y, 'c', p->'c',
        'cartes', (select jsonb_object_agg(q::text, case when q = any(imps) then y else x end) from unnest(o) q),
        'votes', '{}'::jsonb, 'demasques', '[]'::jsonb, 'essais', '{}'::jsonb, 'devines', '[]'::jsonb);
    end if;
  end if;
  d := d || jsonb_build_object('mode', s.mode, 'regle', s.regle, 'ordre', to_jsonb(o), 'rang', 0, 'dits', '[]'::jsonb, 'attente', '{}'::jsonb,
    'noms', (select jsonb_object_agg(id::text, nom) from imposteur.joueurs where id = any(o)));
  delete from imposteur.messages where salle = s.code;
  update imposteur.salles set phase = case when s.mode = 'duel' then 'duel' else 'tour' end, manche = s.manche + 1, paquet = p_paquet,
    sorties = dejas || tirage, info = '', maj = now(), m = d where code = s.code;
end $$;

-- Personnage : dire un mot. Lieu : poser une question à quelqu'un. L'envoi reste caché jusqu'à ce que tout le groupe ait joué.
create function public.imposteur_dire(p_code text, p_jeton uuid, p_texte text, p_cible bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; t text := imposteur.propre(p_texte, 120); mot text; envoi jsonb;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'tour' or j.id <> all(imposteur.attendus(s)) then raise exception 'PAS_TON_TOUR'; end if;
  if t = '' then raise exception 'TEXTE_VIDE'; end if;
  -- On ne peut pas écrire le nom de sa propre carte.
  mot := imposteur.simple(s.m->'cartes'->(j.id::text)->>0);
  if mot <> '' and (imposteur.simple(t) = mot or (length(mot) >= 4 and position(mot in imposteur.simple(t)) > 0)) then raise exception 'MOT_INTERDIT'; end if;
  if s.m->>'mode' = 'lieu' then
    if p_cible is null or p_cible = j.id or not s.m->'ordre' @> to_jsonb(p_cible)
       or not exists (select 1 from imposteur.joueurs where id = p_cible) then raise exception 'CIBLE'; end if;
    envoi := jsonb_build_object('a', p_cible, 'texte', t);
  else envoi := to_jsonb(left(t, 40));
  end if;
  update imposteur.salles set maj = now(), m = jsonb_set(s.m, array['attente', j.id::text], envoi) where code = s.code;
  perform imposteur.suite(s.code);
end $$;

-- Lieu : répondre à la question posée par p_de.
create function public.imposteur_repondre(p_code text, p_jeton uuid, p_de bigint, p_oui boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'reponse' or p_de is null or p_oui is null or s.m->'attente' ? p_de::text
     or not exists (select 1 from jsonb_array_elements(s.m->'questions') q where q->'de' = to_jsonb(p_de) and q->'a' = to_jsonb(j.id)) then raise exception 'REFUSE'; end if;
  update imposteur.salles set maj = now(), m = jsonb_set(s.m, array['attente', p_de::text], to_jsonb(p_oui)) where code = s.code;
  perform imposteur.suite(s.code);
end $$;

-- Un seul imposteur : le dernier choix compte. Plusieurs : chaque appel ajoute ou retire un nom.
create function public.imposteur_voter(p_code text, p_jeton uuid, p_pour bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; l jsonb; k int;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'vote' or p_pour is null or p_pour = j.id or not s.m->'ordre' @> to_jsonb(j.id) or not s.m->'ordre' @> to_jsonb(p_pour) then raise exception 'REFUSE'; end if;
  l := coalesce(s.m->'votes'->(j.id::text), '[]'); k := jsonb_array_length(s.m->'imposteurs');
  if k = 1 then l := jsonb_build_array(p_pour);
  elsif l @> to_jsonb(p_pour) then select coalesce(jsonb_agg(x), '[]') into l from jsonb_array_elements(l) x where x <> to_jsonb(p_pour);
  elsif jsonb_array_length(l) >= k then raise exception 'VOTE_PLEIN';
  else l := l || to_jsonb(p_pour);
  end if;
  update imposteur.salles set maj = now(), m = jsonb_set(s.m, array['votes', j.id::text], l) where code = s.code;
  perform imposteur.suite(s.code);
end $$;

-- Imposteur démasqué : dernière chance de deviner la carte des autres.
create function public.imposteur_deviner(p_code text, p_jeton uuid, p_texte text) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; t text := imposteur.propre(p_texte, 60);
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'chance' or j.id <> all(imposteur.attendus(s)) then raise exception 'REFUSE'; end if;
  if imposteur.simple(t) = '' then raise exception 'TEXTE_VIDE'; end if;
  update imposteur.salles set maj = now(), m = jsonb_set(s.m, array['essais', j.id::text], to_jsonb(t)) where code = s.code;
  perform imposteur.suite(s.code);
end $$;

-- À deux : « même carte » ou « cartes différentes », avec en option le nom de celle de l'autre.
create function public.imposteur_avis(p_code text, p_jeton uuid, p_meme boolean, p_texte text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; t text := imposteur.propre(p_texte, 60);
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'avis' or p_meme is null or j.id <> all(imposteur.attendus(s)) then raise exception 'REFUSE'; end if;
  update imposteur.salles set maj = now(), m = jsonb_set(s.m, array['avis', j.id::text],
    jsonb_build_object('meme', p_meme, 'essai', case when p_meme or imposteur.simple(t) = '' then null else t end)) where code = s.code;
  perform imposteur.suite(s.code);
end $$;

-- Réponse juste mais écrite autrement (nom japonais, faute) : un autre joueur peut l'accepter.
create function public.imposteur_accepter(p_code text, p_jeton uuid, p_qui bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; d jsonb; a jsonb;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j; d := s.m;
  if s.phase <> 'fin' or p_qui is null or p_qui = j.id or not d->'ordre' @> to_jsonb(j.id) then raise exception 'REFUSE'; end if;
  if d->>'forme' = 'duo' then
    a := d->'avis'->p_qui::text;
    if (d->>'meme')::boolean or a->>'essai' is null or (a->>'trouve')::boolean then raise exception 'REFUSE'; end if;
    d := jsonb_set(d, array['avis', p_qui::text, 'trouve'], 'true');
  elsif d->>'forme' = 'imposteur' then
    if not d->'demasques' @> to_jsonb(p_qui) or d->'devines' @> to_jsonb(p_qui) or d->'essais'->>p_qui::text is null
       or d->'imposteurs' @> to_jsonb(j.id) then raise exception 'REFUSE'; end if;
    perform imposteur.marquer(array(select x from unnest(imposteur.ids(d->'ordre')) x where not d->'imposteurs' @> to_jsonb(x)), -1);
    d := jsonb_set(d, '{devines}', (d->'devines') || to_jsonb(p_qui));
  else raise exception 'REFUSE';
  end if;
  perform imposteur.marquer(array[p_qui], 1);
  update imposteur.salles set maj = now(), m = d where code = s.code;
end $$;

create function public.imposteur_message(p_code text, p_jeton uuid, p_texte text) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; t text := imposteur.propre(p_texte, 200);
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if t = '' then raise exception 'TEXTE_VIDE'; end if;
  -- Pendant les tours, seuls les mots et les questions comptent : pas de discussion.
  if s.phase in ('tour', 'reponse', 'chance', 'avis') then raise exception 'REFUSE'; end if;
  if (select count(*) from imposteur.messages where salle = s.code) >= 500 then raise exception 'REFUSE'; end if;
  insert into imposteur.messages(salle, nom, texte) values (s.code, j.nom, t);
  perform imposteur.touche(s.code);
end $$;

/* ---------- Plus fort que ---------- */

-- À son tour, on choisit un personnage. Ceux dont c'est le personnage sont trouvés : 1 point chacun. Les autres joueurs
-- encore cachés doivent dire si le leur est plus fort ou moins fort. Le nom peut être hors de la liste.
create function public.imposteur_duel_choisir(p_code text, p_jeton uuid, p_nom text) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; d jsonb; t text := imposteur.propre(p_nom, 40); pris bigint[];
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j; d := s.m;
  if s.phase <> 'duel' or (d->>'joueur')::bigint <> j.id then raise exception 'PAS_TON_TOUR'; end if;
  if imposteur.simple(t) = '' then raise exception 'TEXTE_VIDE'; end if;
  pris := array(select x from unnest(imposteur.caches(d)) x where x <> j.id and imposteur.simple(d->'caches'->(x::text)->>0) = imposteur.simple(t));
  perform imposteur.marquer(array[j.id], cardinality(pris));
  update imposteur.salles set phase = 'duel_reponse', maj = now(), m = d || jsonb_build_object(
    'question', jsonb_build_object('de', j.id, 'nom', t), 'attente', '{}'::jsonb,
    'trouves', (d->'trouves') || (select coalesce(jsonb_object_agg(x::text, d->'caches'->(x::text)), '{}') from unnest(pris) x),
    'dits', (d->'dits') || (select coalesce(jsonb_agg(jsonb_build_object('rang', d->'rang', 'de', j.id, 'a', x, 'nom', d->'caches'->(x::text)->0, 'rep', 'trouve')), '[]')
                            from unnest(pris) x)) where code = s.code;
  if not imposteur.duel_fini(s.code) then perform imposteur.suite(s.code); end if;
end $$;

create function public.imposteur_duel_repondre(p_code text, p_jeton uuid, p_rep text) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'duel_reponse' or p_rep is null or p_rep not in ('plus', 'moins') or j.id <> all(imposteur.attendus(s)) then raise exception 'REFUSE'; end if;
  update imposteur.salles set maj = now(), m = jsonb_set(s.m, array['attente', j.id::text], to_jsonb(p_rep)) where code = s.code;
  perform imposteur.suite(s.code);
end $$;

-- À deux seulement : l'autre joueur marque le point.
create function public.imposteur_duel_abandonner(p_code text, p_jeton uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; g bigint;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase not in ('duel', 'duel_reponse') or jsonb_array_length(s.m->'ordre') <> 2 or not s.m->'ordre' @> to_jsonb(j.id) then raise exception 'REFUSE'; end if;
  select x into g from unnest(imposteur.ids(s.m->'ordre')) x where x <> j.id;
  perform imposteur.marquer(array[g], 1);
  update imposteur.salles set phase = 'fin', maj = now(), m = (s.m - 'question') || jsonb_build_object('gagnant', g, 'arret', 'abandon') where code = s.code;
end $$;

/* ---------- Débloquer, arrêter, partir ---------- */

-- L'hôte n'attend plus : l'étape se termine avec ce qui a été envoyé.
create function public.imposteur_passer(p_code text, p_jeton uuid, p_phase text, p_rang int) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
  -- L'étape a pu avancer entre l'affichage et le clic.
  if s.phase in ('salon', 'fin') or s.phase <> p_phase or (s.m->>'rang')::int is distinct from p_rang then return; end if;
  perform imposteur.etape(s.code);
  perform imposteur.suite(s.code);
end $$;

-- L'hôte arrête la manche. Plus fort que : les points déjà marqués restent et tout est révélé. Sinon, retour au salon.
create function public.imposteur_arreter(p_code text, p_jeton uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
  if s.phase in ('salon', 'fin') then return; end if;
  if s.m->>'forme' = 'duel' then
    update imposteur.salles set phase = 'fin', maj = now(), m = (s.m - 'question') || jsonb_build_object('arret', 'hote') where code = s.code;
  else perform imposteur.annuler(s.code, j.nom || ' a arrêté la manche.');
  end if;
end $$;

-- Quitter la salle, ou (hôte) retirer quelqu'un. La manche continue sans cette personne tant qu'elle reste jouable.
create function public.imposteur_quitter(p_code text, p_jeton uuid, p_qui bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; k imposteur.joueurs; d jsonb; reste bigint[]; cle text;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j; d := s.m;
  if p_qui is null or p_qui = j.id then k := j;
  else
    if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
    select * into k from imposteur.joueurs where id = p_qui and salle = s.code;
    if not found then return; end if;
  end if;
  delete from imposteur.joueurs where id = k.id;
  if not exists (select 1 from imposteur.joueurs where salle = s.code) then delete from imposteur.salles where code = s.code; return; end if;
  perform imposteur.touche(s.code);
  if s.phase in ('salon', 'fin') or not d->'ordre' @> to_jsonb(k.id) then return; end if;

  cle := k.id::text;
  reste := array(select x from unnest(imposteur.ids(d->'ordre')) x where exists (select 1 from imposteur.joueurs where id = x));
  if cardinality(reste) < (case when d->>'forme' = 'imposteur' then 3 else 2 end)
     or (d->>'forme' = 'imposteur' and not exists (select 1 from unnest(reste) x where d->'imposteurs' @> to_jsonb(x))) then
    perform imposteur.annuler(s.code, k.nom || ' a quitté la salle : manche annulée.');
    return;
  end if;
  if d->>'forme' = 'duel' and not d->'trouves' ? cle then
    -- Son personnage est révélé, sans point pour personne.
    update imposteur.salles set m = jsonb_set(d, array['trouves', cle], d->'caches'->cle) || jsonb_build_object('dits', (d->'dits')
      || jsonb_build_object('rang', d->'rang', 'de', k.id, 'a', k.id, 'nom', d->'caches'->cle->>0, 'rep', 'parti')) where code = s.code;
    if imposteur.duel_fini(s.code) then return; end if;
  end if;
  perform imposteur.suite(s.code);
end $$;

/* ---------- Droits ---------- */

revoke all on all tables in schema imposteur from public, anon, authenticated;
revoke all on all functions in schema imposteur from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'imposteur\_%' loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
