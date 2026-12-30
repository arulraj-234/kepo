-- Document and ensure General Admin tables alongside 001_init.sql & 002_add_deezer_source.sql
CREATE TABLE IF NOT EXISTS public.issues (
    issue_id BIGSERIAL PRIMARY KEY,
    user_id UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    error_log TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_issues_status_created ON public.issues(status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.roadmap_features (
    feature_id BIGSERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'completed', 'shipped', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roadmap_features ENABLE ROW LEVEL SECURITY;
