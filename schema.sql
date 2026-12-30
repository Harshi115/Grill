BEGIN;

CREATE TABLE IF NOT EXISTS cvs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 40000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cv_id uuid NOT NULL REFERENCES cvs(id) ON DELETE RESTRICT,
  title text NOT NULL,
  company text NOT NULL,
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 40000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  position int NOT NULL CHECK (position > 0),
  requirement text NOT NULL,
  priority text NOT NULL CHECK (priority IN ('must-have', 'nice-to-have')),
  skill_tag text NOT NULL CHECK (skill_tag ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  source_quote text NOT NULL,
  UNIQUE (job_id, position)
);

CREATE TABLE IF NOT EXISTS questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requirement_id uuid NOT NULL UNIQUE REFERENCES requirements(id) ON DELETE CASCADE,
  question text NOT NULL,
  rubric jsonb NOT NULL CHECK (jsonb_typeof(rubric) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  response text NOT NULL,
  score int NOT NULL CHECK (score BETWEEN 0 AND 100),
  strengths jsonb NOT NULL CHECK (jsonb_typeof(strengths) = 'array'),
  missing jsonb NOT NULL CHECK (jsonb_typeof(missing) = 'array'),
  feedback text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS voice_samples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  question text NOT NULL,
  answer text NOT NULL,
  segments jsonb NOT NULL CHECK (jsonb_typeof(segments) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Every visitor has a private workspace, identified by a random cookie value.
ALTER TABLE cvs ADD COLUMN IF NOT EXISTS owner_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS owner_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';
ALTER TABLE voice_samples ADD COLUMN IF NOT EXISTS owner_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';
-- Keywords are extracted once per job so scores stay comparable between CV versions.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS keywords jsonb;

CREATE TABLE IF NOT EXISTS ats_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  cv_id uuid NOT NULL REFERENCES cvs(id) ON DELETE CASCADE,
  score int NOT NULL CHECK (score BETWEEN 0 AND 100),
  report jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS resume_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  cv_id uuid NOT NULL REFERENCES cvs(id) ON DELETE CASCADE,
  content text NOT NULL,
  notes jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL,
  job_id uuid REFERENCES jobs(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'coach')),
  content text NOT NULL,
  follow_ups jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_usage (
  owner_id uuid NOT NULL,
  day date NOT NULL DEFAULT current_date,
  calls int NOT NULL DEFAULT 0,
  PRIMARY KEY (day, owner_id)
);

-- What the chat is currently working on for each visitor.
CREATE TABLE IF NOT EXISTS workspaces (
  owner_id uuid PRIMARY KEY,
  cv_id uuid REFERENCES cvs(id) ON DELETE SET NULL,
  job_id uuid REFERENCES jobs(id) ON DELETE SET NULL,
  question_id uuid REFERENCES questions(id) ON DELETE SET NULL,
  pending_job text
);
-- Facts the person adds in the chat, kept with the resume so later rewrites can use them.
ALTER TABLE cvs ADD COLUMN IF NOT EXISTS facts text NOT NULL DEFAULT '';
-- A card holds structured results shown under a message, such as a score or a resume.
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS card jsonb;
-- Resumes can also be improved without a job.
ALTER TABLE resume_versions ALTER COLUMN job_id DROP NOT NULL;

-- A job can be saved before there is a resume.
ALTER TABLE jobs ALTER COLUMN cv_id DROP NOT NULL;
-- Set while a role play is running, for example 'salary'.
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS mode text;

-- Optional accounts. owner_id is the same private ID that guests have, so a guest's data moves into the account.
CREATE TABLE IF NOT EXISTS accounts (
  owner_id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES accounts(owner_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  job_id uuid REFERENCES jobs(id) ON DELETE SET NULL,
  kind text NOT NULL,
  level text NOT NULL,
  items jsonb NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  story jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  job_id uuid REFERENCES jobs(id) ON DELETE CASCADE,
  title text NOT NULL,
  company text NOT NULL,
  status text NOT NULL CHECK (status IN ('saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn')),
  status_date date NOT NULL DEFAULT current_date,
  follow_up date
);
-- A coach or teacher makes a group; members choose to share their scores with it.
CREATE TABLE IF NOT EXISTS groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  name text NOT NULL,
  code text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (group_id, owner_id)
);
CREATE TABLE IF NOT EXISTS telegram_chats (
  chat_id bigint PRIMARY KEY,
  owner_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  last_update bigint NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS interviews_owner_idx ON interviews(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS stories_owner_idx ON stories(owner_id);
CREATE INDEX IF NOT EXISTS applications_owner_idx ON applications(owner_id);
CREATE INDEX IF NOT EXISTS groups_owner_idx ON groups(owner_id);

CREATE INDEX IF NOT EXISTS cvs_owner_idx ON cvs(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS jobs_owner_idx ON jobs(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS voice_owner_idx ON voice_samples(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ats_job_idx ON ats_reports(job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS resume_job_idx ON resume_versions(job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS chat_thread_idx ON chat_messages(owner_id, job_id, id DESC);
CREATE INDEX IF NOT EXISTS jobs_created_idx ON jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS requirements_tag_idx ON requirements(skill_tag);
CREATE INDEX IF NOT EXISTS answers_latest_idx ON answers(question_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS drafts_job_idx ON drafts(job_id, created_at DESC);

-- Each skill is counted at most once per job, even when multiple requirements
-- share that tag. Only the most recent answer to each question counts.
-- A job has a gap for a tag when any assessed requirement with that tag
-- has a latest score below 70. Unanswered requirements are not counted as gaps.
CREATE OR REPLACE VIEW skill_gaps AS
WITH job_tags AS (
  SELECT job_id, unnest(array_agg(DISTINCT skill_tag)) AS skill_tag
  FROM requirements
  GROUP BY job_id
), latest_answers AS (
  SELECT DISTINCT ON (question_id) question_id, score
  FROM answers
  ORDER BY question_id, created_at DESC, id DESC
), assessments AS (
  SELECT r.job_id, r.skill_tag, count(a.score) > 0 AS assessed,
         coalesce(bool_or(a.score < 70), false) AS is_gap
  FROM requirements r
  LEFT JOIN questions q ON q.requirement_id = r.id
  LEFT JOIN latest_answers a ON a.question_id = q.id
  GROUP BY r.job_id, r.skill_tag
)
SELECT jt.skill_tag,
       count(*)::int AS jobs_count,
       count(*) FILTER (WHERE a.assessed)::int AS assessed_jobs,
       count(*) FILTER (WHERE a.is_gap)::int AS gap_jobs,
       j.owner_id
FROM job_tags jt
JOIN assessments a USING (job_id, skill_tag)
JOIN jobs j ON j.id = jt.job_id
GROUP BY jt.skill_tag, j.owner_id;

COMMIT;
