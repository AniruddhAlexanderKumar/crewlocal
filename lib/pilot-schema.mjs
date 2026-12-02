export function migratePilot(connection) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS shift_cancellations (
      shift INTEGER PRIMARY KEY REFERENCES shifts(id), reason TEXT NOT NULL,
      cancelledAt TEXT NOT NULL, cancelledBy TEXT NOT NULL REFERENCES user(id)
    );
    CREATE TABLE IF NOT EXISTS cancellation_requests (
      id INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES jobs(id),
      reason TEXT NOT NULL, requestedAt TEXT NOT NULL, resolvedAt TEXT, resolution TEXT, resolvedBy TEXT REFERENCES user(id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS cancellation_pending_idx ON cancellation_requests(job) WHERE resolvedAt IS NULL;
    CREATE TABLE IF NOT EXISTS job_issues (
      id INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES jobs(id), reporter TEXT NOT NULL REFERENCES user(id),
      category TEXT NOT NULL, body TEXT NOT NULL, requestKey TEXT NOT NULL, createdAt TEXT NOT NULL,
      resolvedAt TEXT, resolvedBy TEXT REFERENCES user(id), resolution TEXT, internalNote TEXT,
      UNIQUE(reporter, requestKey)
    );
  `);
  const table = connection.prepare("SELECT sql FROM sqlite_schema WHERE name = 'notifications'").get();
  if (table?.sql.includes("'issue-resolved'")) return;
  if (table) connection.exec('ALTER TABLE notifications RENAME TO notifications_before_pilot');
  connection.exec(`
    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY, recipient TEXT NOT NULL REFERENCES user(id), eventKey TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('offer','room-ready','withdrawal','room-access','coverage-restored','cancellation','issue-resolved','review')),
      job INTEGER NOT NULL REFERENCES jobs(id), requirement INTEGER REFERENCES requirements(id), createdAt TEXT NOT NULL, readAt TEXT,
      UNIQUE (recipient, eventKey)
    );
  `);
  if (table) connection.exec('INSERT INTO notifications SELECT * FROM notifications_before_pilot; DROP TABLE notifications_before_pilot');
  connection.exec(`CREATE INDEX notifications_inbox_idx ON notifications(recipient, id DESC);
    CREATE INDEX notifications_unread_idx ON notifications(recipient) WHERE readAt IS NULL;`);
}
