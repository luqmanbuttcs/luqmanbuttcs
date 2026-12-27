// Reads public GitHub data and saves it to data/github.json.
// Needs GITHUB_TOKEN. Without it, nothing is fetched and the cards use sample data.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = (p) => new URL(p, import.meta.url);
const { username } = JSON.parse(await readFile(here('config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN found, so no data was fetched. The cards will use sample data.');
  process.exit(0);
}

async function query(text, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'profile-cards' },
    body: JSON.stringify({ query: text, variables }),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  if (body.errors) throw new Error(body.errors.map((e) => e.message).join('; '));
  if (!body.data.user) throw new Error(`GitHub user "${username}" was not found`);
  return body.data.user;
}

const profile = await query(
  `query($login: String!) {
    user(login: $login) {
      followers { totalCount }
      pullRequests { totalCount }
      issues { totalCount }
      contributionsCollection {
        contributionYears
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount contributionLevel weekday } }
        }
      }
    }
  }`,
  { login: username },
);

// Commits are only counted per year, so add up every year.
const years = profile.contributionsCollection.contributionYears;
let commits = 0;
if (years.length) {
  const parts = years.map(
    (y) => `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { totalCommitContributions }`,
  );
  const perYear = await query(`query($login: String!) { user(login: $login) { ${parts.join('\n')} } }`, { login: username });
  commits = Object.values(perYear).reduce((sum, y) => sum + y.totalCommitContributions, 0);
}

// Own public repos, 100 at a time.
let repos = 0;
let stars = 0;
let cursor = null;
const languages = new Map();
do {
  const { repositories } = await query(
    `query($login: String!, $after: String) {
      user(login: $login) {
        repositories(first: 100, after: $after, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
          totalCount
          pageInfo { hasNextPage endCursor }
          nodes { stargazerCount languages(first: 20) { edges { size node { name color } } } }
        }
      }
    }`,
    { login: username, after: cursor },
  );
  repos = repositories.totalCount;
  for (const repo of repositories.nodes) {
    stars += repo.stargazerCount;
    for (const { size, node } of repo.languages.edges) {
      const entry = languages.get(node.name) ?? { name: node.name, color: node.color, size: 0 };
      entry.size += size;
      languages.set(node.name, entry);
    }
  }
  cursor = repositories.pageInfo.hasNextPage ? repositories.pageInfo.endCursor : null;
} while (cursor);

const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const calendar = profile.contributionsCollection.contributionCalendar;
const data = {
  commits,
  pullRequests: profile.pullRequests.totalCount,
  issues: profile.issues.totalCount,
  stars,
  repos,
  followers: profile.followers.totalCount,
  languages: [...languages.values()].sort((a, b) => b.size - a.size),
  calendar: {
    total: calendar.totalContributions,
    days: calendar.weeks.flatMap((w, week) =>
      w.contributionDays.map((d) => ({
        date: d.date, week, weekday: d.weekday, count: d.contributionCount, level: LEVELS.indexOf(d.contributionLevel),
      })),
    ),
  },
};

await mkdir(here('data/'), { recursive: true });
await writeFile(here('data/github.json'), JSON.stringify(data, null, 1));
console.log(`Saved data for ${username}: ${commits} commits, ${repos} repos, ${calendar.totalContributions} contributions this year.`);
