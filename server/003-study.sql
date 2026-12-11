CREATE TABLE events_v3 (
  event_id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES participants(participant_id),
  event_type TEXT NOT NULL CHECK(event_type IN (
    'session_started','pretest_submitted','condition_assigned','scenario_continue','first_question_sent',
    'first_response_started','first_display_started','first_response_visible','first_continued',
    'prs_submitted','followup_sent','followup_display_started','followup_visible',
    'disclosure_submitted','posttest_submitted','pilot_feedback_submitted','withdrawn'
  )),
  stage TEXT NOT NULL,
  server_received_at TEXT NOT NULL,
  UNIQUE(participant_id, event_type)
) STRICT;
INSERT INTO events_v3 SELECT * FROM events ORDER BY rowid;
DROP TABLE events;
ALTER TABLE events_v3 RENAME TO events;
