import { execFileSync } from "node:child_process";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

const [prefix, version, ...submodules] = process.argv.slice(2);
const currentTag = `${prefix}${version}`;

const findPreviousTag = () => {
  try {
    return git(
      "describe",
      "--tags",
      "--abbrev=0",
      `--match=${prefix}*`,
      `--exclude=${currentTag}`,
      "HEAD",
    );
  } catch {
    return null;
  }
};

const previousTag = findPreviousTag();

if (!previousTag) {
  console.log("## What's new\n");
  console.log("- First release");
  console.log();
  process.exit(0);
}

const commitAt = (revision, submodule) =>
  git("rev-parse", `${revision}:${submodule}`);

const hidden = /^(ver(sion)? bump|bump|oops|wip)\b/i;
const subjects = new Set();

for (const submodule of submodules) {
  const before = commitAt(previousTag, submodule);
  const after = commitAt("HEAD", submodule);
  if (before === after) continue;

  const log = git(
    "-C",
    submodule,
    "log",
    "--no-merges",
    "--format=%s",
    `${before}..${after}`,
  );

  for (const subject of log.split("\n")) {
    if (subject && !hidden.test(subject)) subjects.add(subject);
  }
}

console.log("## What's new\n");
if (subjects.size === 0) console.log("- Small fixes and improvements");
for (const subject of subjects) console.log(`- ${subject}`);
console.log();
