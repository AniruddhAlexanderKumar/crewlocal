const eligibleJobs = `SELECT jobs.id, jobs.operator_fee FROM jobs JOIN user ON user.id = jobs.owner AND user.role = 'Customer'
  WHERE jobs.review_status = 'approved' AND EXISTS (SELECT 1 FROM shifts JOIN shift_closures ON shift_closures.shift = shifts.id WHERE shifts.job = jobs.id)
    AND NOT EXISTS (SELECT 1 FROM shifts LEFT JOIN shift_closures ON shift_closures.shift = shifts.id
      WHERE shifts.job = jobs.id AND shift_closures.shift IS NULL
        AND NOT EXISTS (SELECT 1 FROM shift_cancellations WHERE shift = shifts.id))
    AND NOT EXISTS (SELECT 1 FROM settlements WHERE settlements.job = jobs.id)`;

export function refreshSettlementLines(connection, job) {
  connection.prepare(`
    INSERT INTO settlement_lines (job, requirement, worker, agreedPay, outcome, prefill, amount)
    SELECT shifts.job, requirements.id, applications.worker, requirements.pay,
      CASE WHEN applications.status = 'withdrawn' THEN 'withdrawn' ELSE latest_attendance.status END,
      CASE WHEN latest_attendance.status = 'checked_out' AND applications.status = 'confirmed' THEN requirements.pay ELSE 0 END,
      CASE WHEN latest_attendance.status = 'checked_out' AND applications.status = 'confirmed' THEN requirements.pay ELSE 0 END
    FROM applications JOIN requirements ON requirements.id = applications.requirement
    JOIN shifts ON shifts.id = requirements.shift LEFT JOIN latest_attendance
      ON latest_attendance.requirement = applications.requirement AND latest_attendance.worker = applications.worker
    WHERE shifts.job = ? AND NOT EXISTS (SELECT 1 FROM shift_cancellations WHERE shift = shifts.id) AND applications.status IN ('confirmed','withdrawn')
    ON CONFLICT(job, requirement, worker) DO UPDATE SET outcome = excluded.outcome,
      amount = CASE WHEN settlement_lines.prefill = excluded.prefill THEN settlement_lines.amount ELSE excluded.prefill END,
      reason = CASE WHEN settlement_lines.prefill = excluded.prefill THEN settlement_lines.reason ELSE NULL END,
      prefill = excluded.prefill
  `).run(job);
}

export function createSettlements(connection, job) {
  const statement = connection.prepare(eligibleJobs + (job === undefined ? '' : ' AND jobs.id = ?'));
  const rows = job === undefined ? statement.all() : statement.all(job);
  const create = connection.prepare('INSERT INTO settlements (job, fee, createdAt) VALUES (?, ?, ?)');
  for (const row of rows) {
    create.run(row.id, row.operator_fee, new Date().toISOString());
    refreshSettlementLines(connection, row.id);
  }
}

export function migrateSettlements(connection) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS settlements (
      job INTEGER PRIMARY KEY REFERENCES jobs(id), fee INTEGER NOT NULL CHECK (fee >= 0),
      createdAt TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
      needsReview INTEGER NOT NULL DEFAULT 0, finalTotal INTEGER, finalizedAt TEXT, finalizedBy TEXT REFERENCES user(id)
    );
    CREATE TABLE IF NOT EXISTS settlement_lines (
      id INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES settlements(job),
      requirement INTEGER NOT NULL REFERENCES requirements(id), worker TEXT NOT NULL REFERENCES user(id),
      agreedPay INTEGER NOT NULL CHECK (agreedPay > 0),
      outcome TEXT NOT NULL CHECK (outcome IN ('checked_out','no_show','withdrawn')),
      prefill INTEGER NOT NULL CHECK (prefill >= 0), amount INTEGER NOT NULL CHECK (amount >= 0), reason TEXT,
      UNIQUE (job, requirement, worker), UNIQUE (job, id)
    );
    CREATE INDEX IF NOT EXISTS settlement_worker_idx ON settlement_lines(worker, job);
    CREATE TABLE IF NOT EXISTS settlement_adjustments (
      id INTEGER PRIMARY KEY, job INTEGER NOT NULL, line INTEGER NOT NULL,
      attendanceEvent INTEGER UNIQUE REFERENCES attendance_events(id), requestKey TEXT,
      suggested INTEGER NOT NULL, amount INTEGER, reason TEXT,
      approvedBy TEXT REFERENCES user(id), approvedAt TEXT,
      FOREIGN KEY (job,line) REFERENCES settlement_lines(job,id), UNIQUE (job,requestKey)
    );
    CREATE TABLE IF NOT EXISTS settlement_payments (
      id INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES settlements(job), line INTEGER,
      amount INTEGER NOT NULL CHECK (amount <> 0), paidOn TEXT NOT NULL, method TEXT NOT NULL, reference TEXT,
      requestKey TEXT NOT NULL, reversalOf INTEGER UNIQUE REFERENCES settlement_payments(id), reason TEXT,
      recordedBy TEXT NOT NULL REFERENCES user(id), recordedAt TEXT NOT NULL,
      FOREIGN KEY (job,line) REFERENCES settlement_lines(job,id),
      CHECK ((reversalOf IS NULL AND amount > 0) OR (reversalOf IS NOT NULL AND amount < 0)),
      UNIQUE (job,requestKey)
    );
    CREATE INDEX IF NOT EXISTS settlement_payments_balance_idx ON settlement_payments(job,line);
  `);
  createSettlements(connection, undefined);
}
