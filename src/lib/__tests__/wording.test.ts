import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

// One name for each thing (docs/DAYMARK_SIMPLICITY_AUDIT.md §5). These words were
// retired from what people read. Internal names (routes, tables, keys) stay.

const ROOT = join(__dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'types' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Visible text only: comments can say what they like. */
const withoutComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const RETIRED = [
  'Platform Owner',
  'Organization & team',
  'your organization',
  'Organization:',
  'review queue',
  'asked you to review',
  'reviewed your task',
  'for your review',
  'review history',
  'review requests',
  'Changes requested',
  'Security-relevant',
  'Just me (private)',
  'Prefills a task',
  'This series',
  'in the series',
  'Manage group members',
  'Manage all groups',
  'no groups',
  'The group becomes',
  'its groups',
  'groups or modules',
  'Module permissions',
  'I asked others',
  'Completed per day',
  'Chat info',
  'Manage chat"',
  'Active now',
  'Pending activation',
  'only read chats they belong to',
  'Nobody sees a chat',
  'only members see this chat',
  'Offline mode',
  "You're offline",
  'Go offline',
  'Email and push delivery',
  'In-app notifications',
];

describe('retired wording', () => {
  const files = sourceFiles(ROOT).map((path) => ({ path: relative(ROOT, path), text: withoutComments(readFileSync(path, 'utf8')) }));

  it.each(RETIRED)('"%s" stays gone', (phrase) => {
    expect(files.filter((f) => f.text.includes(phrase)).map((f) => f.path)).toEqual([]);
  });

  it('calls a chat a chat in visible text', () => {
    const quoted = /(['"`>])[^'"`<>\n]*\bconversations?\b[^'"`<>\n]*(['"`<])/;
    expect(files.filter((f) => quoted.test(f.text)).map((f) => f.path)).toEqual([]);
  });
});
