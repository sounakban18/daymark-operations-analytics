-- Adds the Ocean, Forest and Dusk color themes (cosmetic; no authorization
-- depends on profiles.color_theme). Idempotent.
alter table public.profiles drop constraint if exists profiles_color_theme_known;
alter table public.profiles add constraint profiles_color_theme_known
  check (color_theme in ('daymark', 'yy', 'ocean', 'forest', 'dusk'));
