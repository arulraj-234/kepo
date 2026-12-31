-- Kepo v2 — Track Flags Table (Global suppression / user reporting for instrumental or wrong tracks)
CREATE TABLE IF NOT EXISTS public.track_flags (
    id BIGSERIAL PRIMARY KEY,
    source TEXT NOT NULL CHECK (source IN ('jiosaavn', 'deezer', 'local')),
    external_id TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('instrumental', 'wrong_song', 'low_quality', 'other')),
    note TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    artist_name TEXT NOT NULL DEFAULT '',
    reported_by UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'hidden' CHECK (status IN ('open', 'hidden', 'dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_track_flags_lookup ON public.track_flags(source, external_id, status);
ALTER TABLE public.track_flags ENABLE ROW LEVEL SECURITY;
