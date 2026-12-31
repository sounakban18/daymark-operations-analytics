-- Per-user color theme, synced across devices like theme_preference
-- (appearance). Additive and idempotent. The value is purely cosmetic: profiles
-- remain self-editable only, and no authorization depends on it.

alter table public.profiles add column if not exists color_theme text not null default 'daymark';

alter table public.profiles drop constraint if exists profiles_color_theme_known;
alter table public.profiles add constraint profiles_color_theme_known check (color_theme in ('daymark', 'yy', 'ocean', 'forest', 'dusk')); -- kept in sync with 20261101000001 so re-running is safe
