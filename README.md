# The Crew People

The Crew People is a local Next.js, TypeScript, and SQLite marketplace for jobs with one or more roles and shifts in Jamshedpur.

## Pilot handoff

- [Operator playbook](docs/operator-playbook.md) for invitations, staffing, exceptions, and reconciliation.
- [Technical runbook](docs/technical-runbook.md) for the production launcher, HTTPS, migrations, and backups. See [Vercel setup](docs/technical-runbook.md#vercel) to run the full app with a durable hosted database.

## First run

Requires Node.js 24 or newer and npm. From the project directory:

```sh
npm ci
node -e 'console.log("BETTER_AUTH_SECRET=" + require("node:crypto").randomBytes(32).toString("hex"))' >> .env.local
npm run dev
```

Generate the secret once and keep `.env.local` private. Open [http://127.0.0.1:3000](http://127.0.0.1:3000). If using a different host or port, set `BETTER_AUTH_URL` in `.env.local` to the exact browser origin and start Next.js on that port. The server binds to loopback. SQLite migrations create empty tables on first use. The default database is `data/crewlocal.sqlite`. Set `CREWLOCAL_DB` to a different path to start with a separate database.

Create a Customer or Worker account with **Create an account**, then sign in. Passwords must have at least 12 characters. Better Auth hashes passwords and manages server-side sessions. This local flow uses email as a sign-in identifier without email verification.

## Create an operator

From the same project directory, using Bash, replace the name and email with the operator's actual details. Enter the operator’s password at the prompt.

```sh
read -rsp 'Operator password: ' crewlocal_operator_password
printf '\n'
printf '%s\n' "$crewlocal_operator_password" | npm run operator:create -- "Full Name" operator@example.com
unset crewlocal_operator_password
```

Sign in through the same sign-in page. Public signup accepts only Customer or Worker.

## Booking workflow

1. **Post a job** starts with one shift and one crew role. Set the task, category, area, IST shift times, headcount, and INR pay per worker. Open **Add roles or shifts** to define more shifts or roles, each with its own headcount, pay, and optional skill requirements. Review the staffing breakdown before posting. Each job has one site. Put the exact location in the private address field.
2. Workers can browse before completing **My profile**. The feed groups openings by job and filters by area, category, or IST shift start date. Workers can express interest once per role and shift after adding a display name and primary work area. **My applications** shows each application and offer with the role and shift time.
3. The operator offers slots by role and shift. An outstanding offer reserves one slot for that role. Declining releases it. Workers can express interest in overlapping shifts, but the server blocks overlapping offers and confirmations, including across jobs. Back-to-back shifts are allowed.
4. The first confirmation creates one private onboarding room in the same transaction. Later confirmed workers join the same room. The crew becomes ready once all roles in all shifts are filled. The posting customer, operator, and confirmed workers can see the exact address, reporting instructions, and crew display names grouped by shift and role. Account emails stay private.

On startup, existing jobs become one shift with a **Crew member** role. Headcount, pay, skills, applications, offers, confirmations, and room links carry forward. Older jobs without a category display as **Other**. If an older booking already has overlapping offers, those offers are preserved and the worker must decline a conflicting offer before accepting the other. Previously confirmed bookings stay confirmed.

## Withdrawals and replacements

In **My applications**, a confirmed worker can expand **Withdraw from assignment**, review the job, role, and shift, and confirm before the shift starts in IST. After the shift begins, the worker should contact the operator. The withdrawn assignment stays in the operator’s staffing history. Any other confirmed assignment stays active.

The customer and operator see **Replacement needed** on the affected role and its confirmed count. Workers can apply when a slot is available, and the operator can offer it to an eligible applicant for that role and shift. A pending offer holds the slot, a decline releases it, and an accepted offer restores coverage.

An existing room keeps its URL and shows the current roster and staffing status. A withdrawn worker keeps access only while confirmed for another assignment on that job. A replacement gains access on confirmation. The group can coordinate while staffing is still in progress.

## Attendance and shift closeout

- Open **Manage attendance** from the operator staffing desk. From the scheduled shift start, record **Check in**, **Check out**, or **Mark no-show** for confirmed workers, including jobs without a room. The Crew People records actual times in IST per assignment. Withdrawn assignments remain visible in history.
- Use **Correct attendance** to enter the corrected status and actual IST times with a reason. The operator history shows the previous and new values, who recorded the update, and when. Corrections to a closed shift must leave the assignment checked out or marked no-show.
- The shift start is the cutoff for applications, offers, and confirmations. Outstanding offers expire at the start and their holds stop counting. Future shifts keep their own staffing and offers.
- After the scheduled end, close the shift once every confirmed worker is checked out or marked no-show. Unfilled slots are counted separately. The job is **Completed** when all its shifts are closed. Completion and no-shows do not change room URLs or staffing records.
- Customers see per-role totals in **My jobs**, and workers see their own attendance in **My applications**. Correction reasons and operator audit details stay in the operator view.

## Notifications and room chat

**Notifications** shows unread alerts for offers, new job rooms, withdrawals, replacements gaining access, and restored coverage. Use **View offer** to jump to the specific assignment in **My applications**, where expired offers show their current status. **Mark as read** updates your own inbox. Alerts arrive in the app.

In a private job room, **Conversation** shows plain-text messages with the sender’s display name, role, and IST timestamp. The room checks for new messages every five seconds. Use **Load older messages** to see earlier history. The posting customer, operator, and currently confirmed workers share the same conversation, including confirmed replacements. If a worker withdraws from their last assignment on the job, their room and chat access end. Completed rooms keep their conversation history and are read-only.

The migration adds empty chat and notification tables. Existing bookings and room links carry forward, and their historical events do not generate new alerts.

## Settlements and manual payment records

**Estimate before posting.** The estimate is the sum of headcount × agreed pay across every role and shift, plus the operator fee. Configure a fixed fee with `CREWLOCAL_OPERATOR_FEE_INR` in `.env.local` (for example, `25.50`). The default is zero. The Crew People validates and stores money in integer paise. The saved fee and each assignment’s agreed rate stay with the job when configuration changes. Older bookings have a zero operator fee.

**Review before finalizing.** Open **Review settlement** on a completed job. Closing the last shift creates one draft. Checked-out assignments start at the full agreed rate. No-shows and withdrawals appear at ₹0 for review. An unfilled slot appears separately and has no payout line. The customer bill is the sum of the reviewed payouts plus the saved fee. Enter a reason for any draft payout that differs from its prefill.

An attendance correction flags an unfinalized draft for recalculation. Recalculating refreshes affected attendance outcomes and resets overrides where the prefilled amount changed. Once finalized, the original bill and payouts stay fixed. Later attendance corrections appear as linked adjustments for explicit operator review. Approved adjustments change the current balances and keep the original amounts visible.

**Record payments already made.** From the finalized settlement, choose **Record customer receipt** or **Record worker payout** and enter the amount, date, method, and optional reference. Partial transactions reduce only their own balance. To correct an entry, record a reversal with a reason, then enter the correct payment. If an approved adjustment reduces a balance below the amount already paid, the page shows the overpayment. These records do not move funds or require bank credentials.

Customers can open their own bill and receipt history from **My jobs**. Workers can open their own finalized payouts from **My applications**. Worker payment references and operator adjustment reasons stay in the operator settlement view.

## Pilot job review

Set `CREWLOCAL_PILOT_MODE=1` to require operator approval before new jobs publish. Anyone can sign up as a Customer or Worker. Operator accounts are created through the CLI. Without pilot mode, new jobs publish immediately.


- **Job review.** New pilot jobs enter **Pilot desk → Job review**. Approve to publish, or supply a reason to request changes or decline. The customer sees the result in **My jobs** and can revise and resubmit a returned job. Bookings that were already live remain approved.
- **Cancellations.** Customers send requests from **My jobs**. In **Pilot desk → Cancellations**, review the affected workers, select one upcoming shift or all remaining upcoming shifts, and enter a reason. The app ends those holds and assignments, preserves their history, and alerts affected workers and the customer. In-progress and closed shifts stay intact. If no active shifts remain, authorized users can still read the original room. Cancelled shifts produce no automatic payout or cancellation fee. Review the cancellation explicitly before finalizing a settlement for shifts that ran. If no shift ran, The Crew People does not create a bill.
- **Private issues.** Customers and assigned workers use **My issues**, including after closeout. In **Pilot desk → Issues**, resolve a report with a message for that reporter, and use the separate internal note for operator context. Attendance and payment corrections still go through their audited screens.

## Legacy demo databases

The old prototype used shared identities and never had registered user accounts. Old sessions are ignored. Jobs tied to the old shared customer stay out of the new workspace because a current account cannot establish ownership. Startup preserves legacy rows and adds the new account tables. Keep the old database if you need to review bookings entered during the demo.

With the old server stopped, run the following against the intended database. The default is the same path as the app. Stop the new server before backing up the database with a SQLite backup tool and running the explicit deletion.

```sh
npm run legacy:cleanup -- --dry-run
npm run legacy:cleanup -- --apply
```

The command requires the original seed marker, all three original job fingerprints, their linked dates, and the exact original application and room records. If any part differs or has unexpected dependencies, it leaves the entire set intact. Separately posted jobs and their bookings are always preserved. If an unchanged seed booking was used for actual work, retain the database as-is.

## Verify

```sh
npm run build
npm run verify
```

Verification starts a production server with a temporary SQLite database and a generated secret. It removes that database when done and never uses the configured app database. The suite checks simple and multi-role posting, shift filtering, role capacity, scheduling conflicts, concurrent confirmations, pre-shift withdrawals, replacement reservations, room access changes, attendance, short-shift closeout, chat access and pagination, notification routing, manual settlement and payment reconciliation, pilot review and cancellation races, private issue handling, and migration of existing bookings. Set `CREWLOCAL_VERIFY_LARGE=1` to include a 40-worker booking.

Run the repeatable phone drill after building:

```sh
npm run verify:phone
```

The drill needs OpenSSL and Chromium. It defaults to `/usr/bin/chromium`; set `CREWLOCAL_CHROMIUM` to a different executable path if needed. It starts a strict production pilot behind a temporary local HTTPS proxy, drives Chromium with a 360 × 800 touch viewport, and deletes its test SQLite files and credentials afterward. Only the test fixture’s scheduled windows are advanced to exercise attendance and closeout without waiting.


The operator lands on **Pilot desk**, which links to review, staffing and replacement gaps, attendance, and draft settlements. Workers can jump to pending offers from **My applications**. Before submitting, customers can review IST shift timing, headcount, and estimated cost.

Run the desktop browser drill with `CREWLOCAL_TEST_DESKTOP=1 npm run verify:phone`. To run the same workflow against a disposable local libSQL server, set `CREWLOCAL_TEST_SQLD` to the path of the `sqld` binary. That drill runs two Next.js processes to check a race for the final slot and concurrent confirmation. Unset any hosted database credentials before either drill.

## UI components

The Crew People uses TypeScript with shared styles in `app/style.css`. The Depot job submission button lives in `components/ui` with its own stylesheet. That folder is the conventional location for reusable shadcn components. Depot uses React, CSS, and inline SVG, with no extra packages or image assets required.

If you adopt Tailwind for future components, install `tailwindcss`, `@tailwindcss/postcss`, and `postcss`. Configure the Tailwind PostCSS plugin, add `@import "tailwindcss";` to your global stylesheet, then run `npx shadcn@latest init`. Review the generated styling and choose `components/ui` for shared UI.

### Language selection

The Crew People opens in English by default. Use the language button to switch between English and Hindi. The browser remembers your choice. Names, job descriptions, addresses and messages written by users remain as entered.

### Phone signup and sign-in

Phone verification is optional. Create a Twilio Verify service configured for six-digit SMS codes and set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_VERIFY_SERVICE_SID` as server-side environment variables. Run `npm run db:migrate` for local SQLite or `npm run db:migrate:hosted` for the hosted database before enabling those variables. Restart or redeploy after configuring them. The feature stays hidden until the credentials and phone schema are present.

Customers and workers can use an Indian mobile number to create an account or sign in. Existing users should sign in with email and use **Phone sign-in** in their workspace to link a number to their current account. A number can belong to one account. Operator access continues through email and the existing CLI provisioning workflow. Twilio verifies codes, and CrewLocal throttles requests by number and by Vercel client IP. Local and other deployments use a shared IP quota unless hosted on Vercel.

Before inviting users to try phone sign-in, verify your Twilio account can deliver Verify SMS to Indian numbers and test a signup and return sign-in on a real phone. Remove the Twilio variables and restart to disable the feature. Phone-only users need SMS access to sign in.


### Production launch check

1. Take a backup or create a restore point for the hosted database. Apply the hosted migration using the existing production database connection. The phone migration adds columns, an index, a trigger, and a rate-limit table. The previous app can still read existing email accounts and booking records. Keep the new schema when rolling back the app so verified numbers remain on disk.
2. Create the first operator using `npm run operator:create` with explicitly supplied credentials if the production health check reports no operator. Verify that the operator can sign in and open the Pilot desk.
3. Configure Twilio Verify on Vercel and redeploy. Run `npm run check:launch -- https://the-crew-people.vercel.app`. It checks the live HTTPS site, backend readiness, operator presence, and both phone entry pages without creating accounts or sending SMS.
4. On an Indian phone, verify delivery, signup, sign-out, and a return sign-in to the same account. In a separate staging database, run a booking from job approval through settlement. Run `npm run verify:otp`, `npm run verify`, and `npm run verify:phone` against an isolated database before release.
5. Decide who handles account recovery if someone loses access to their number, cancellations, and private reports. Confirm customer terms and the notice explaining how the service uses phone numbers and shares them with its SMS provider before a public launch.
