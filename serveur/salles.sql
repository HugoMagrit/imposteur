-- L'imposteur : salles en ligne (Supabase). À coller dans SQL Editor ; relançable sans risque.
-- Tout est rangé dans le schéma privé « imposteur » : les navigateurs n'y ont aucun accès direct.
-- Ils passent uniquement par les fonctions public.imposteur_*, qui ne renvoient à chacun que ce
-- qu'il a le droit de voir (sa propre carte, jamais celle des autres pendant la manche).

create schema if not exists imposteur;
revoke all on schema imposteur from public, anon, authenticated;

create table if not exists imposteur.salles (
  code      text primary key,
  mode      text not null default 'personnage',
  regle     text not null default 'ignore',
  tours     int  not null default 2,
  reglages  jsonb not null default '{}',   -- animés cochés, pour les réafficher
  paquet    jsonb not null default '[]',   -- pioche envoyée au lancement de la partie
  sorties   int[] not null default '{}',   -- numéros déjà tirés
  phase     text not null default 'salon', -- salon, tour, reponse, vote, chance, duel, duel_reponse, fin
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

/* ---------- Outils internes ---------- */

create or replace function imposteur.propre(p text, p_max int) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(coalesce(p, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), p_max);
$$;

-- Comparaison tolérante : majuscules, accents, ponctuation.
create or replace function imposteur.simple(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(translate(lower(coalesce(p, '')), 'àâäáãéèêëíîïìóôöòõúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', '', 'g');
$$;

-- Le joueur derrière un jeton, et la salle verrouillée le temps de l'action.
create or replace function imposteur.entrer(p_code text, p_jeton uuid, out s imposteur.salles, out j imposteur.joueurs)
language plpgsql set search_path = '' as $$
begin
  select * into s from imposteur.salles where code = upper(p_code) for update;
  if not found then raise exception 'SALLE_INCONNUE'; end if;
  select * into j from imposteur.joueurs where salle = s.code and jeton = p_jeton;
  if not found then raise exception 'JOUEUR_INCONNU'; end if;
end $$;

-- L'hôte est le plus ancien joueur encore connecté : s'il part, le suivant prend le relais.
create or replace function imposteur.hote(p_code text) returns bigint
language sql stable set search_path = '' as $$
  select id from imposteur.joueurs where salle = p_code order by (vu > now() - interval '40 seconds') desc, id limit 1;
$$;

create or replace function imposteur.touche(p_code text) returns void
language sql set search_path = '' as $$ update imposteur.salles set maj = now() where code = p_code; $$;

-- Après une prise de parole : joueur suivant, ou vote quand tous les tours sont faits.
create or replace function imposteur.avancer(p_code text) returns void
language plpgsql set search_path = '' as $$
declare s imposteur.salles; n int; r int;
begin
  select * into s from imposteur.salles where code = p_code;
  n := jsonb_array_length(s.m->'ordre'); r := (s.m->>'rang')::int + 1;
  update imposteur.salles set maj = now(),
    m = (s.m - 'question') || jsonb_build_object('rang', r),
    phase = case when r >= n * s.tours then 'vote' else 'tour' end
  where code = p_code;
end $$;

-- Fin de manche : points, puis tout est révélé.
create or replace function imposteur.conclure(p_code text, p_demasque boolean, p_devine boolean) returns void
language plpgsql set search_path = '' as $$
declare s imposteur.salles; imp bigint;
begin
  select * into s from imposteur.salles where code = p_code;
  imp := (s.m->>'imposteur')::bigint;
  if not p_demasque then update imposteur.joueurs set score = score + 2 where id = imp;
  elsif p_devine then update imposteur.joueurs set score = score + 1 where id = imp;
  else update imposteur.joueurs set score = score + 1
       where salle = p_code and id <> imp and s.m->'ordre' @> to_jsonb(id);
  end if;
  update imposteur.salles set phase = 'fin', maj = now(),
    m = s.m || jsonb_build_object('demasque', p_demasque, 'devine', p_devine) where code = p_code;
end $$;

create or replace function imposteur.depouiller(p_code text) returns void
language plpgsql set search_path = '' as $$
declare s imposteur.salles; premier text; nb int; ex int;
begin
  select * into s from imposteur.salles where code = p_code;
  select value, count(*) into premier, nb from jsonb_each_text(s.m->'votes') group by value order by count(*) desc limit 1;
  select count(*) into ex from (select 1 from jsonb_each_text(s.m->'votes') group by value having count(*) = nb) t;
  if ex = 1 and premier = s.m->>'imposteur' then
    update imposteur.salles set phase = 'chance', maj = now() where code = p_code;
  else perform imposteur.conclure(p_code, false, false);
  end if;
end $$;

/* ---------- Fonctions appelées par le site ---------- */

create or replace function public.imposteur_creer(p_nom text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text; j imposteur.joueurs; nom text := imposteur.propre(p_nom, 16);
begin
  if nom = '' then raise exception 'NOM_VIDE'; end if;
  delete from imposteur.salles where maj < now() - interval '12 hours';
  if (select count(*) from imposteur.salles) >= 300 then raise exception 'TROP_DE_SALLES'; end if;
  loop
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 24)::int, 1), '') into c from generate_series(1, 5);
    begin insert into imposteur.salles(code) values (c); exit;
    exception when unique_violation then null; end;
  end loop;
  insert into imposteur.joueurs(salle, nom) values (c, nom) returning * into j;
  return jsonb_build_object('code', c, 'jeton', j.jeton);
end $$;

create or replace function public.imposteur_rejoindre(p_code text, p_nom text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; base text := imposteur.propre(p_nom, 16); n text; k int := 2;
begin
  if base = '' then raise exception 'NOM_VIDE'; end if;
  select * into s from imposteur.salles where code = upper(btrim(p_code)) for update;
  if not found then raise exception 'SALLE_INCONNUE'; end if;
  if (select count(*) from imposteur.joueurs where salle = s.code) >= 8 then raise exception 'SALLE_PLEINE'; end if;
  n := base;
  while exists (select 1 from imposteur.joueurs where salle = s.code and lower(nom) = lower(n)) loop
    n := left(base, 14) || ' ' || k; k := k + 1;
  end loop;
  insert into imposteur.joueurs(salle, nom) values (s.code, n) returning * into j;
  perform imposteur.touche(s.code);
  return jsonb_build_object('code', s.code, 'jeton', j.jeton);
end $$;

-- L'état de la salle vu par un joueur. p_h : empreinte du dernier état reçu, pour ne rien renvoyer si rien n'a changé.
create or replace function public.imposteur_voir(p_code text, p_jeton uuid, p_h text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; r jsonb; h text; imp bigint; dedans boolean; fini boolean; ouvert boolean;
begin
  select * into s from imposteur.salles where code = upper(p_code);
  if not found then raise exception 'SALLE_INCONNUE'; end if;
  select * into j from imposteur.joueurs where salle = s.code and jeton = p_jeton;
  if not found then raise exception 'JOUEUR_INCONNU'; end if;
  if j.vu < now() - interval '10 seconds' then update imposteur.joueurs set vu = now() where id = j.id; end if;

  r := jsonb_build_object('code', s.code, 'moi', j.id, 'hote', imposteur.hote(s.code), 'mode', s.mode, 'regle', s.regle,
    'tours', s.tours, 'reglages', s.reglages, 'phase', s.phase, 'manche', s.manche, 'info', s.info,
    'joueurs', (select jsonb_agg(jsonb_build_object('id', id, 'nom', nom, 'score', score, 'la', id = j.id or vu > now() - interval '40 seconds') order by id)
                from imposteur.joueurs where salle = s.code),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('nom', nom, 'texte', texte) order by id), '[]')
                 from (select * from imposteur.messages where salle = s.code order by id desc limit 40) t));
  if s.m->>'mode' = 'duel' then
    fini := s.phase = 'fin'; dedans := s.m->'ordre' @> to_jsonb(j.id);
    r := r || jsonb_build_object('mode_manche', 'duel', 'ordre', s.m->'ordre', 'rang', s.m->'rang', 'dits', s.m->'dits', 'question', s.m->'question',
      'dedans', dedans, 'anime', s.m->'anime', 'persos', s.m->'persos', 'mien', s.m->'caches'->(j.id::text));
    if fini then r := r || jsonb_build_object('caches', s.m->'caches', 'gagnant', s.m->'gagnant', 'abandon', s.m->'abandon'); end if;
  elsif s.phase <> 'salon' then
    imp := (s.m->>'imposteur')::bigint; dedans := s.m->'ordre' @> to_jsonb(j.id);
    fini := s.phase = 'fin'; ouvert := s.phase in ('chance', 'fin');
    r := r || jsonb_build_object('mode_manche', s.m->'mode', 'ordre', s.m->'ordre', 'rang', s.m->'rang', 'dits', s.m->'dits', 'question', s.m->'question', 'dedans', dedans,
      'carte', case when not dedans then null
                    when j.id = imp then jsonb_build_object('mot', s.m->'autre', 'averti', s.regle <> 'ignore' or ouvert)
                    else jsonb_build_object('mot', s.m->'commun', 'averti', false) end,
      'ont_vote', (select coalesce(jsonb_agg(k::bigint), '[]') from jsonb_object_keys(s.m->'votes') k),
      'mon_vote', s.m->'votes'->(j.id::text));
    if ouvert then r := r || jsonb_build_object('imposteur', imp, 'votes', s.m->'votes'); end if;
    if fini then r := r || jsonb_build_object('commun', s.m->'commun', 'autre', s.m->'autre', 'points_communs', s.m->'c',
      'demasque', s.m->'demasque', 'devine', s.m->'devine', 'essai', s.m->'essai'); end if;
  end if;
  h := md5(r::text);
  if h = p_h then return jsonb_build_object('h', h); end if;
  return r || jsonb_build_object('h', h);
end $$;

create or replace function public.imposteur_regler(p_code text, p_jeton uuid, p_mode text, p_regle text, p_tours int, p_reglages jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
  if s.phase not in ('salon', 'fin') or p_mode not in ('personnage', 'lieu', 'duel') or p_regle not in ('ignore', 'sait', 'sans')
     or p_tours not between 1 and 5 or length(p_reglages::text) > 3000 then raise exception 'REFUSE'; end if;
  update imposteur.salles set mode = p_mode, regle = p_regle, tours = p_tours, reglages = p_reglages, maj = now() where code = s.code;
end $$;

-- p_paquet : [{"a": [nom, animé, image], "b": [...], "c": points communs}, ...]. Le tirage est fait ici : l'hôte ne le connaît pas.
create or replace function public.imposteur_lancer(p_code text, p_jeton uuid, p_paquet jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; n int; i int; ids bigint[]; imp bigint; p jsonb; x jsonb; y jsonb; dejas int[];
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
  if s.phase not in ('salon', 'fin') or s.mode = 'duel' then raise exception 'REFUSE'; end if;
  if jsonb_typeof(p_paquet) <> 'array' or length(p_paquet::text) > 200000 then raise exception 'PAQUET'; end if;
  n := jsonb_array_length(p_paquet);
  if n = 0 then raise exception 'PAQUET'; end if;
  select array_agg(id order by random()) into ids from imposteur.joueurs where salle = s.code and vu > now() - interval '40 seconds';
  if coalesce(array_length(ids, 1), 0) < 3 then raise exception 'TROIS_JOUEURS'; end if;

  dejas := case when s.paquet = p_paquet then s.sorties else '{}' end;
  select g into i from generate_series(0, n - 1) g where g <> all(dejas) order by random() limit 1;
  if i is null then
    dejas := '{}'; i := floor(random() * n)::int;
  end if;
  p := p_paquet->i;
  if jsonb_typeof(p->'a') is distinct from 'array' or jsonb_typeof(p->'b') is distinct from 'array' then raise exception 'PAQUET'; end if;
  imp := ids[1 + floor(random() * array_length(ids, 1))::int];
  -- Sans mot, l'imposteur ne peut pas ouvrir la manche.
  if s.regle = 'sans' and ids[1] = imp then ids := ids[2:] || imp; end if;
  x := p->'a'; y := p->'b';
  if s.mode = 'personnage' and random() < 0.5 then x := p->'b'; y := p->'a'; end if;
  delete from imposteur.messages where salle = s.code;
  update imposteur.salles set phase = 'tour', manche = s.manche + 1, paquet = p_paquet, sorties = dejas || i, info = '', maj = now(),
    m = jsonb_build_object('mode', s.mode, 'ordre', to_jsonb(ids), 'rang', 0, 'dits', '[]'::jsonb, 'votes', '{}'::jsonb, 'imposteur', imp,
      'commun', x, 'autre', case when s.regle = 'sans' then 'null'::jsonb else y end, 'c', p->'c')
  where code = s.code;
end $$;

-- Mode Personnage : dire un mot. Mode Lieu : poser une question à quelqu'un.
create or replace function public.imposteur_dire(p_code text, p_jeton uuid, p_texte text, p_cible bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; t text := imposteur.propre(p_texte, 120); mot text; cartes jsonb;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'tour' or (s.m->'ordre'->>((s.m->>'rang')::int % jsonb_array_length(s.m->'ordre')))::bigint <> j.id then raise exception 'PAS_TON_TOUR'; end if;
  if t = '' then raise exception 'TEXTE_VIDE'; end if;
  -- On ne peut pas écrire le nom de sa propre carte.
  cartes := case when j.id = (s.m->>'imposteur')::bigint then s.m->'autre' else s.m->'commun' end;
  mot := imposteur.simple(cartes->>0);
  if mot <> '' and (imposteur.simple(t) = mot or (length(mot) >= 4 and position(mot in imposteur.simple(t)) > 0)) then raise exception 'MOT_INTERDIT'; end if;
  if s.mode = 'personnage' then
    update imposteur.salles set m = jsonb_set(s.m, '{dits}', (s.m->'dits') || jsonb_build_object('de', j.id, 'texte', left(t, 40))) where code = s.code;
    perform imposteur.avancer(s.code);
  else
    if p_cible is null or p_cible = j.id or not s.m->'ordre' @> to_jsonb(p_cible) then raise exception 'CIBLE'; end if;
    update imposteur.salles set phase = 'reponse', maj = now(),
      m = s.m || jsonb_build_object('question', jsonb_build_object('de', j.id, 'a', p_cible, 'texte', t)) where code = s.code;
  end if;
end $$;

create or replace function public.imposteur_repondre(p_code text, p_jeton uuid, p_oui boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'reponse' or (s.m->'question'->>'a')::bigint <> j.id or p_oui is null then raise exception 'REFUSE'; end if;
  update imposteur.salles set m = jsonb_set(s.m, '{dits}', (s.m->'dits') || ((s.m->'question') || jsonb_build_object('oui', p_oui))) where code = s.code;
  perform imposteur.avancer(s.code);
end $$;

create or replace function public.imposteur_voter(p_code text, p_jeton uuid, p_pour bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; v jsonb;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'vote' or p_pour is null or p_pour = j.id or not s.m->'ordre' @> to_jsonb(j.id) or not s.m->'ordre' @> to_jsonb(p_pour) then raise exception 'REFUSE'; end if;
  v := (s.m->'votes') || jsonb_build_object(j.id::text, p_pour);
  update imposteur.salles set maj = now(), m = jsonb_set(s.m, '{votes}', v) where code = s.code;
  if (select count(*) from jsonb_object_keys(v)) = jsonb_array_length(s.m->'ordre') then perform imposteur.depouiller(s.code); end if;
end $$;

create or replace function public.imposteur_deviner(p_code text, p_jeton uuid, p_texte text) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; t text := imposteur.propre(p_texte, 60); a text; b text; ok boolean;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'chance' or (s.m->>'imposteur')::bigint <> j.id then raise exception 'REFUSE'; end if;
  if imposteur.simple(t) = '' then raise exception 'TEXTE_VIDE'; end if;
  a := imposteur.simple(t); b := imposteur.simple(s.m->'commun'->>0);
  -- « Kakashi Hatake » compte pour « Kakashi », « Todoroki » pour « Shoto Todoroki ».
  ok := a = b or (length(b) >= 4 and position(b in a) > 0) or (length(a) >= 4 and position(a in b) > 0);
  update imposteur.salles set m = s.m || jsonb_build_object('essai', t) where code = s.code;
  perform imposteur.conclure(s.code, true, ok);
end $$;

-- Réponse juste mais écrite autrement (nom japonais, faute) : un autre joueur peut l'accepter.
create or replace function public.imposteur_accepter(p_code text, p_jeton uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; imp bigint;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  imp := (s.m->>'imposteur')::bigint;
  if s.phase <> 'fin' or not (s.m->>'demasque')::boolean or (s.m->>'devine')::boolean or s.m->>'essai' is null
     or j.id = imp or not s.m->'ordre' @> to_jsonb(j.id) then raise exception 'REFUSE'; end if;
  update imposteur.joueurs set score = score - 1 where salle = s.code and id <> imp and s.m->'ordre' @> to_jsonb(id);
  update imposteur.joueurs set score = score + 1 where id = imp;
  update imposteur.salles set maj = now(), m = s.m || '{"devine": true}' where code = s.code;
end $$;

create or replace function public.imposteur_message(p_code text, p_jeton uuid, p_texte text) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; t text := imposteur.propre(p_texte, 200);
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if t = '' then raise exception 'TEXTE_VIDE'; end if;
  -- Pendant les tours, seuls les mots et les questions comptent : pas de discussion.
  if s.phase in ('tour', 'reponse', 'chance') then raise exception 'REFUSE'; end if;
  if (select count(*) from imposteur.messages where salle = s.code) >= 300 then raise exception 'REFUSE'; end if;
  insert into imposteur.messages(salle, nom, texte) values (s.code, j.nom, t);
  perform imposteur.touche(s.code);
end $$;

-- L'hôte débloque la partie quand quelqu'un ne joue plus.
create or replace function public.imposteur_passer(p_code text, p_jeton uuid, p_phase text, p_rang int) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
  -- L'étape a pu avancer entre l'affichage et le clic.
  if s.phase <> p_phase or (s.m->>'rang')::int is distinct from p_rang then return; end if;
  if s.phase in ('tour', 'reponse') then perform imposteur.avancer(s.code);
  elsif s.phase = 'vote' then perform imposteur.depouiller(s.code);
  elsif s.phase = 'chance' then perform imposteur.conclure(s.code, true, false);
  elsif s.phase in ('duel', 'duel_reponse') then
    update imposteur.salles set phase = 'duel', maj = now(), m = (s.m - 'question') || jsonb_build_object('rang', p_rang + 1) where code = s.code;
  end if;
end $$;

-- Quitter la salle, ou (hôte) retirer quelqu'un. Une manche en cours avec cette personne est annulée.
create or replace function public.imposteur_quitter(p_code text, p_jeton uuid, p_qui bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; k imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if p_qui is null or p_qui = j.id then k := j;
  else
    if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
    select * into k from imposteur.joueurs where id = p_qui and salle = s.code;
    if not found then return; end if;
  end if;
  delete from imposteur.joueurs where id = k.id;
  if not exists (select 1 from imposteur.joueurs where salle = s.code) then delete from imposteur.salles where code = s.code; return; end if;
  if s.phase <> 'salon' and s.m->'ordre' @> to_jsonb(k.id) then
    update imposteur.salles set phase = 'salon', m = '{}', maj = now(),
      info = k.nom || case when s.phase = 'fin' then ' a quitté la salle.' else ' a quitté la salle : manche annulée.' end where code = s.code;
  else perform imposteur.touche(s.code);
  end if;
end $$;

/* ---------- Duel : deux joueurs, un personnage caché chacun, tous deux du même animé ---------- */

-- p_paquet : [{"g": animé, "p": [[nom, animé, image], ...]}, ...]
create or replace function public.imposteur_duel_lancer(p_code text, p_jeton uuid, p_paquet jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; n int; i int; ids bigint[]; dejas int[]; persos jsonb; x jsonb; y jsonb;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if j.id <> imposteur.hote(s.code) then raise exception 'PAS_HOTE'; end if;
  if s.phase not in ('salon', 'fin') or s.mode <> 'duel' then raise exception 'REFUSE'; end if;
  if jsonb_typeof(p_paquet) <> 'array' or length(p_paquet::text) > 200000 then raise exception 'PAQUET'; end if;
  n := jsonb_array_length(p_paquet);
  if n = 0 then raise exception 'PAQUET'; end if;
  select array_agg(id order by id) into ids from imposteur.joueurs where salle = s.code and vu > now() - interval '40 seconds';
  if coalesce(array_length(ids, 1), 0) <> 2 then raise exception 'DEUX_JOUEURS'; end if;
  -- Un joueur sur deux commence.
  if s.manche % 2 = 1 then ids := array[ids[2], ids[1]]; end if;

  dejas := case when s.paquet = p_paquet then s.sorties else '{}' end;
  select g into i from generate_series(0, n - 1) g where g <> all(dejas) order by random() limit 1;
  if i is null then
    dejas := '{}'; i := floor(random() * n)::int;
  end if;
  persos := p_paquet->i->'p';
  if jsonb_typeof(persos) is distinct from 'array' or jsonb_array_length(persos) < 4 then raise exception 'PAQUET'; end if;
  select value into x from jsonb_array_elements(persos) order by random() limit 1;
  select value into y from jsonb_array_elements(persos) where value->>0 <> x->>0 order by random() limit 1;
  if x->>0 is null or y->>0 is null then raise exception 'PAQUET'; end if;
  delete from imposteur.messages where salle = s.code;
  update imposteur.salles set phase = 'duel', manche = s.manche + 1, paquet = p_paquet, sorties = dejas || i, info = '', maj = now(),
    m = jsonb_build_object('mode', 'duel', 'ordre', to_jsonb(ids), 'rang', 0, 'dits', '[]'::jsonb, 'anime', p_paquet->i->'g', 'persos', persos,
      'caches', jsonb_build_object(ids[1]::text, x, ids[2]::text, y))
  where code = s.code;
end $$;

-- « Ton personnage est-il plus fort que … ? » Le nom peut être hors de la liste.
create or replace function public.imposteur_duel_demander(p_code text, p_jeton uuid, p_nom text) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; t text := imposteur.propre(p_nom, 40);
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'duel' or (s.m->'ordre'->>((s.m->>'rang')::int % 2))::bigint <> j.id then raise exception 'PAS_TON_TOUR'; end if;
  if imposteur.simple(t) = '' then raise exception 'TEXTE_VIDE'; end if;
  update imposteur.salles set phase = 'duel_reponse', maj = now(), m = s.m || jsonb_build_object('question', jsonb_build_object('de', j.id, 'nom', t)) where code = s.code;
end $$;

create or replace function public.imposteur_duel_repondre(p_code text, p_jeton uuid, p_rep text) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'duel_reponse' or not s.m->'ordre' @> to_jsonb(j.id) or (s.m->'question'->>'de')::bigint = j.id
     or p_rep is null or p_rep not in ('plus', 'moins', 'egal') then raise exception 'REFUSE'; end if;
  -- Comparé à lui-même, un personnage est à égalité : pas de fausse piste.
  if p_rep <> 'egal' and imposteur.simple(s.m->'question'->>'nom') = imposteur.simple(s.m->'caches'->(j.id::text)->>0) then raise exception 'EGALITE'; end if;
  update imposteur.salles set phase = 'duel', maj = now(),
    m = (s.m - 'question') || jsonb_build_object('rang', (s.m->>'rang')::int + 1, 'dits', (s.m->'dits') || ((s.m->'question') || jsonb_build_object('rep', p_rep)))
  where code = s.code;
end $$;

-- Annoncer un nom à la place d'une question : trouvé, la manche est gagnée ; raté, le tour passe.
create or replace function public.imposteur_duel_deviner(p_code text, p_jeton uuid, p_nom text) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; autre text; trouve boolean;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase <> 'duel' or (s.m->'ordre'->>((s.m->>'rang')::int % 2))::bigint <> j.id then raise exception 'PAS_TON_TOUR'; end if;
  if not exists (select 1 from jsonb_array_elements(s.m->'persos') where value->>0 = p_nom) then raise exception 'REFUSE'; end if;
  autre := s.m->'ordre'->>(((s.m->>'rang')::int + 1) % 2);
  trouve := s.m->'caches'->autre->>0 = p_nom;
  if trouve then update imposteur.joueurs set score = score + 1 where id = j.id; end if;
  update imposteur.salles set phase = case when trouve then 'fin' else 'duel' end, maj = now(),
    m = s.m || jsonb_build_object('rang', (s.m->>'rang')::int + 1, 'dits', (s.m->'dits') || jsonb_build_object('de', j.id, 'nom', p_nom, 'rep', case when trouve then 'trouve' else 'rate' end))
      || case when trouve then jsonb_build_object('gagnant', j.id) else '{}'::jsonb end
  where code = s.code;
end $$;

create or replace function public.imposteur_duel_abandonner(p_code text, p_jeton uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e record; s imposteur.salles; j imposteur.joueurs; g bigint;
begin
  e := imposteur.entrer(p_code, p_jeton); s := e.s; j := e.j;
  if s.phase not in ('duel', 'duel_reponse') or not s.m->'ordre' @> to_jsonb(j.id) then raise exception 'REFUSE'; end if;
  select value::bigint into g from jsonb_array_elements_text(s.m->'ordre') where value::bigint <> j.id;
  update imposteur.joueurs set score = score + 1 where id = g;
  update imposteur.salles set phase = 'fin', maj = now(), m = (s.m - 'question') || jsonb_build_object('gagnant', g, 'abandon', true) where code = s.code;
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
