# Daymark | Team operations and task analytics

Daymark helps a team turn conversations into assigned work, track deadlines and review outcomes. Its **Your week** dashboard answers two different questions. How much of this week's workload is complete? How much work did I finish over the last seven days?

Built for one organization per deployment, Daymark runs on the web, iOS and Android. Membership is invitation-only. You can [explore the metrics](#reproduce-the-analysis) without an account or [run your own workspace](#run-your-own-workspace) with a Supabase project.

## From a message to a decision

A teammate asks for a revised sales report in a group chat. Turn the message into a task, assign the analyst and a reviewer, and set a Friday deadline. The task stays linked to the message as the analyst works through a checklist and submits the report for review. The reviewer can approve it or request changes.

- **Plan work** with recurring tasks, multiple assignees and a deadline calendar.
- **Coordinate** through group messages, mentions, attachments and in-app notifications.
- **Track progress** with a personal completion rate, a seven-day chart and counts by task status.
- **Manage access** with invitations, departments, permissions and an audit log. Administrators can also export and restore chat backups.

The interface supports five color themes, light and dark modes, and system appearance. Glass effects adapt to platform support and transparency preferences.

## Reproduce the analysis

From the repository root, use Node.js 24 LTS and npm. This example uses synthetic task records and requires no Supabase credentials.

```bash
npm ci
npm test -- --runInBand --runTestsByPath src/features/tasks/__tests__/stats.test.ts
```

The [test fixture](src/features/tasks/__tests__/stats.test.ts) takes a snapshot at noon on Thursday, October 29, 2026. Six tasks are assigned to one person. Four are due that week, two of those are complete, and one unfinished task is past its deadline.

| Metric | Definition | Expected result |
| --- | --- | --- |
| Weekly completion | Completed tasks due this week divided by all tasks due this week | **50%** (2 of 4) |
| Overdue workload | Unfinished tasks with a deadline before the snapshot, across all weeks | **1** |
| Completions by day | Completed tasks grouped by completion date, October 23–29 | **0, 0, 0, 0, 1, 0, 1** |
| Open work | Unfinished tasks grouped by current status, including undated tasks | **1** in progress, **1** blocked, **1** in review |

**How to read the result.** One task was due Tuesday morning and finished Tuesday afternoon. It counts toward the 50% completion rate even though it was late. The dashboard measures progress against the week's workload. A separate on-time delivery metric would need to compare completion timestamps with deadlines.

### Data model and reporting limits

- **Grain.** The [PostgreSQL schema](supabase/migrations/20261027000001_schema.sql) stores one row per task. A task can link to a source message and have multiple checklist items, comments and reviews. Aggregate these child records by task ID before joining them to a task report to avoid inflated counts.
- **Scope.** The [dashboard query and calculations](src/features/tasks/stats.ts) use up to 1,000 visible tasks assigned to the signed-in person, including [co-assigned tasks](supabase/migrations/20261106000001_task_assignees_series.sql). Larger workloads may be incomplete. Summing personal totals can double-count shared tasks.
- **Time windows.** The [calendar week](src/lib/dates.ts) starts Monday at local midnight. The chart uses today and the six preceding local dates. A task without a deadline can still appear in the chart.
- **Missing data.** When nothing is due, the completion rate is undefined and displays as a dash. A failed task lookup produces a warning so it cannot be mistaken for an empty queue.

## Run your own workspace

Use a fresh Supabase project. The repository includes the database schema and setup scripts. It does not include a shared workspace, demo login or production records.

1. **Install dependencies.** Clone or download this repository, open its root directory and run `npm ci` with Node.js 24 LTS. Skip this step if you already ran the analysis above.
2. **Configure the client.** Copy [.env.example](.env.example) to `.env`. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from your project. Leave the optional web push key blank for now.
3. **Initialize the database.** Set `DATABASE_URL` in your terminal environment for the target database. Run `npm run db:migrate`, then `npm run test:db`. The first command changes the database. The second runs access-policy tests in rolled-back transactions. See [setup sections 4–5](docs/SETUP.md#4-database-migrations) for SQL Editor instructions and email settings.
4. **Configure email access.** Enable email and password sign-in, disable public registration and allow both `/account/accept-invitation` and `/account/reset-password` on your app's origin. The default development origin is `http://localhost:8081`.
5. **Start the web app** with `npm run dev`. Keep it running. If Expo chooses a different port, update the allowed URLs and invitation redirect to match.
6. **Create the first administrator.** In a second terminal, copy [.env.provision.example](.env.provision.example) to `.env.provision`. Follow [the provisioning instructions](docs/SETUP.md#6-first-organization-super-admin-one-time), run `npm run provision:super-admin` and open the emailed invitation. Remove the temporary credentials file after provisioning.
7. **Invite teammates.** Deploy [invite-member](supabase/functions/invite-member) as described in [setup section 7](docs/SETUP.md#7-invitations-for-everyone-else-edge-function). The same guide covers web biometrics, deployment and optional web push.

**Keep credentials separate.** Expo bundles every `EXPO_PUBLIC_` value into the client. Keep database credentials, service-role keys, private push keys and administrator passwords out of client variables and Git. Use synthetic data in screenshots, sample exports and issues.

## Development

The client uses Expo SDK 58, React Native 0.88, Expo Router, TypeScript and TanStack Query. Supabase provides PostgreSQL, Auth, Row Level Security, Realtime, Storage and Edge Functions.

| Command | Purpose |
| --- | --- |
| `npm start` | Open the Expo development server |
| `npm run android` / `npm run ios` | Start Expo for the selected native target with a compatible development build |
| `npm run lint` / `npm run typecheck` | Check lint rules and TypeScript types |
| `npm test -- --runInBand` | Run the unit and component suites, including theme contrast and metric tests |
| `npm run format:check` | Check formatting without changing files |
| `npm run build:web` | Export the web app to `dist/` |
| `npm run db:types` | Regenerate TypeScript definitions from the configured database using the Supabase CLI |

### Project guides

- [Setup and deployment](docs/SETUP.md) covers Windows, native builds, invitations and hosting.
- [Access model](docs/SECURITY_MODEL.md) explains permissions, database policies and limitations.
- [Testing guide](docs/TESTING.md) includes manual checks and database tests.
- [Chat backup guide](docs/CHAT_BACKUP.md) covers exports and restoration.

For implementation details, start with the [Home dashboard](src/app/%28app%29/home.tsx), [feature modules](src/features), [shared components](src/components/ui), [theme definitions](src/theme/tokens.ts) and [database migrations](supabase/migrations).
