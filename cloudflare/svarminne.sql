-- Kjøres én gang i D1-databasen som er bundet til QuizHub som DB.
-- Rettelser er avgrenset til spørsmål, fasit og innsendt svar.
CREATE TABLE IF NOT EXISTS qh_answer_reviews (
  revision INTEGER PRIMARY KEY AUTOINCREMENT,
  challenge_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  position INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  expected TEXT NOT NULL,
  response TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK(verdict IN ('correct','incorrect')),
  UNIQUE(challenge_id, uid, position)
);
CREATE INDEX IF NOT EXISTS qh_answer_reviews_lookup
ON qh_answer_reviews(question_id, expected, response, revision DESC);

CREATE VIEW IF NOT EXISTS qh_submitted_answers AS
SELECT p.challenge_id, p.uid, CAST(a.key AS INTEGER) AS position,
       json_extract(q.value,'$.id') AS question_id,
       json_extract(q.value,'$.answer') AS expected,
       lower(replace(replace(replace(trim(json_extract(a.value,'$.response')), 'Æ','æ'),'Ø','ø'),'Å','å')) AS response,
       json_extract(a.value,'$.verdict') AS verdict,
       coalesce(json_extract(a.value,'$.manualOverride'),0) AS manual
FROM participants p JOIN challenges c ON c.id=p.challenge_id
JOIN json_each(p.answers_json) a
JOIN json_each(c.questions_json) q ON q.key=a.key
WHERE p.submitted_at IS NOT NULL;

-- Enighet blant gamle manuelle rettinger kan gjenbrukes selv om tidspunktet mangler.
-- Bruk bare historikken ved første installasjon.
CREATE TABLE IF NOT EXISTS qh_review_migrations (name TEXT PRIMARY KEY);
INSERT OR IGNORE INTO qh_answer_reviews
  (challenge_id,uid,position,question_id,expected,response,verdict)
SELECT a.challenge_id,a.uid,a.position,a.question_id,a.expected,a.response,a.verdict
FROM qh_submitted_answers a
JOIN (SELECT question_id,expected,response FROM qh_submitted_answers
      WHERE manual=1 GROUP BY question_id,expected,response HAVING min(verdict)=max(verdict)) agreed
USING(question_id,expected,response)
WHERE a.manual=1 AND a.response<>'' AND a.verdict IN ('correct','incorrect')
AND NOT EXISTS (SELECT 1 FROM qh_review_migrations WHERE name='initial');
INSERT OR IGNORE INTO qh_review_migrations VALUES ('initial');

-- En ny manuell avgjørelse får ny revisjon. Angre fjerner bare rettingen
-- på dette svaret, slik at en eventuell tidligere avgjørelse får virkning.
CREATE TRIGGER IF NOT EXISTS qh_remember_review
AFTER UPDATE OF answers_json ON participants
WHEN OLD.submitted_at IS NOT NULL AND NEW.answers_json IS NOT OLD.answers_json
BEGIN
  DELETE FROM qh_answer_reviews
  WHERE challenge_id=NEW.challenge_id AND uid=NEW.uid
    AND position IN (SELECT key FROM json_each(NEW.answers_json)
                     WHERE coalesce(json_extract(value,'$.manualOverride'),0)=0);
  INSERT OR REPLACE INTO qh_answer_reviews
    (challenge_id,uid,position,question_id,expected,response,verdict)
  SELECT a.challenge_id,a.uid,a.position,a.question_id,a.expected,a.response,a.verdict
  FROM qh_submitted_answers a JOIN json_each(OLD.answers_json) old_item ON old_item.key=a.position
  WHERE a.challenge_id=NEW.challenge_id AND a.uid=NEW.uid AND a.manual=1
    AND a.response<>'' AND a.question_id IS NOT NULL AND a.expected IS NOT NULL
    AND a.verdict IN ('correct','incorrect')
    AND (coalesce(json_extract(old_item.value,'$.manualOverride'),0)=0
         OR json_extract(old_item.value,'$.verdict') IS NOT a.verdict);
END;

CREATE TRIGGER IF NOT EXISTS qh_grade_with_reviews
AFTER UPDATE OF submitted_at ON participants
WHEN OLD.submitted_at IS NULL AND NEW.submitted_at IS NOT NULL
BEGIN
  UPDATE participants
  SET (answers_json,score)=(
    SELECT json_group_array(json(CASE WHEN remembered IS NULL THEN item
                          ELSE json_set(item,'$.verdict',remembered,'$.autoVerdict',remembered) END)),
           count(*) FILTER (WHERE coalesce(remembered,original)='correct')
    FROM (
      SELECT j.value AS item, a.verdict AS original,
             (SELECT r.verdict FROM qh_answer_reviews r
              WHERE r.question_id=a.question_id AND r.expected=a.expected AND r.response=a.response
              ORDER BY r.revision DESC LIMIT 1) AS remembered
      FROM qh_submitted_answers a JOIN json_each(NEW.answers_json) j ON j.key=a.position
      WHERE a.challenge_id=NEW.challenge_id AND a.uid=NEW.uid
      ORDER BY a.position
    )
  )
  WHERE challenge_id=NEW.challenge_id AND uid=NEW.uid;
END;
