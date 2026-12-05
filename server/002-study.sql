CREATE TABLE participants_v2 (
  participant_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  stage TEXT NOT NULL CHECK(stage IN (
    'pretest','scenario','chat_first_ready','chat_first_pending','prs','chat_followup','posttest',
    'pilot_feedback','completed','withdrawn'
  )),
  status TEXT NOT NULL CHECK(status IN ('in_progress','completed','withdrawn')),
  condition TEXT CHECK(condition IN ('A','B')),
  answers TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(answers)),
  session_hash TEXT UNIQUE,
  session_expires_at INTEGER,
  created_at TEXT,
  withdrawn_at TEXT
) STRICT;
INSERT INTO participants_v2 SELECT * FROM participants;

CREATE TABLE events_v2 (
  event_id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES participants(participant_id),
  event_type TEXT NOT NULL CHECK(event_type IN (
    'session_started','pretest_submitted','condition_assigned','scenario_continue','first_question_sent',
    'first_response_started','first_response_visible','prs_submitted','followup_sent','followup_visible',
    'disclosure_submitted','posttest_submitted','pilot_feedback_submitted','withdrawn'
  )),
  stage TEXT NOT NULL,
  server_received_at TEXT NOT NULL,
  UNIQUE(participant_id, event_type)
) STRICT;
INSERT INTO events_v2 SELECT * FROM events ORDER BY rowid;

DROP TABLE events;
DROP TABLE participants;
ALTER TABLE participants_v2 RENAME TO participants;
ALTER TABLE events_v2 RENAME TO events;
CREATE INDEX participants_by_run ON participants(run_id, status);
