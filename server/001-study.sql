CREATE TABLE store_identity (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  mode TEXT NOT NULL CHECK(mode IN ('pilot','main'))
) STRICT;

CREATE TABLE runs (
  run_id TEXT PRIMARY KEY,
  stimulus_version TEXT NOT NULL UNIQUE,
  questionnaire_version TEXT NOT NULL,
  presentation_version TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  pack TEXT NOT NULL CHECK(json_valid(pack)),
  consent_notice TEXT NOT NULL,
  approval_ref TEXT NOT NULL,
  withdrawal_policy TEXT NOT NULL CHECK(withdrawal_policy = 'erase-keep-enrollment-marker'),
  target INTEGER NOT NULL CHECK(target > 0),
  is_open INTEGER NOT NULL DEFAULT 0 CHECK(is_open IN (0,1))
) STRICT;
CREATE UNIQUE INDEX one_open_run ON runs(is_open) WHERE is_open = 1;

CREATE TABLE participants (
  participant_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  stage TEXT NOT NULL CHECK(stage IN (
    'pretest','scenario','chat_first_ready','chat_first_pending','prs','chat_followup','posttest','completed','withdrawn'
  )),
  status TEXT NOT NULL CHECK(status IN ('in_progress','completed','withdrawn')),
  condition TEXT CHECK(condition IN ('A','B')),
  answers TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(answers)),
  session_hash TEXT UNIQUE,
  session_expires_at INTEGER,
  created_at TEXT,
  withdrawn_at TEXT
) STRICT;
CREATE INDEX participants_by_run ON participants(run_id, status);

CREATE TABLE invites (
  invite_hash TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  expires_at INTEGER NOT NULL,
  participant_id TEXT UNIQUE REFERENCES participants(participant_id)
) STRICT;

CREATE TABLE events (
  event_id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES participants(participant_id),
  event_type TEXT NOT NULL CHECK(event_type IN (
    'session_started','pretest_submitted','condition_assigned','scenario_continue','first_question_sent',
    'first_response_started','first_response_visible','prs_submitted','followup_sent','followup_visible',
    'disclosure_submitted','posttest_submitted','withdrawn'
  )),
  stage TEXT NOT NULL,
  server_received_at TEXT NOT NULL,
  UNIQUE(participant_id, event_type)
) STRICT;

CREATE TABLE receipts (
  participant_id TEXT NOT NULL REFERENCES participants(participant_id),
  action TEXT NOT NULL,
  request_key TEXT NOT NULL,
  payload_digest TEXT NOT NULL,
  PRIMARY KEY(participant_id, action),
  UNIQUE(participant_id, request_key)
) STRICT;

CREATE TABLE withdrawal_receipts (
  confirmation_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
) STRICT;
