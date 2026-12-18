// Boost X entry: validates POSTS.json (1-4 public X posts by one account,
// each quoting/replying a different @makefunai pool post) and writes a
// deterministic manifest report. An empty list is the staged state before
// the account owner posts; it validates cleanly so the repo can be checked
// ahead of time, but a real entry must name at least one post.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const RESERVED = new Set([
  "home", "explore", "notifications", "messages", "search", "settings",
  "i", "intent", "share", "login", "signup", "about", "tos", "privacy",
]);

type Post = { handle: string; id: string; url: string };

function parsePost(raw: unknown): Post {
  if (typeof raw !== "string") throw new Error("each post must be a string URL");
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error(`not a URL: ${raw}`);
  }
  if (u.protocol !== "https:") throw new Error(`post URL must be https: ${raw}`);
  if (u.username || u.password || u.port) throw new Error(`post URL carries credentials or a port: ${raw}`);
  const host = u.hostname.toLowerCase();
  if (!["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"].includes(host)) {
    throw new Error(`post URL host is not X: ${raw}`);
  }
  const parts = u.pathname.split("/").filter(Boolean);
  let handle: string, id: string;
  if (parts.length === 3 && parts[1] === "status") {
    [handle, , id] = parts;
  } else if (parts.length === 4 && parts[0] === "i" && parts[1] === "web" && parts[2] === "status") {
    handle = "";
    id = parts[3];
  } else {
    throw new Error(`post URL is not a status link: ${raw}`);
  }
  if (!/^[0-9]{5,25}$/.test(id)) throw new Error(`post id is malformed: ${raw}`);
  if (handle) {
    if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) throw new Error(`handle is malformed: ${raw}`);
    const lower = handle.toLowerCase();
    if (RESERVED.has(lower)) throw new Error(`handle is a reserved route word: ${raw}`);
    if (lower === "makefunai") throw new Error("entry posts cannot be @makefunai's own posts");
    handle = lower;
  }
  return { handle, id, url: handle ? `https://x.com/${handle}/status/${id}` : `https://x.com/i/web/status/${id}` };
}

function main(): void {
  const manifest = JSON.parse(readFileSync(join(here, "POSTS.json"), "utf8"));
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
    throw new Error("POSTS.json must be an object");
  }
  const keys = Object.keys(manifest);
  if (keys.length !== 1 || keys[0] !== "posts") throw new Error('POSTS.json must hold exactly one field: "posts"');
  if (!Array.isArray(manifest.posts)) throw new Error('"posts" must be an array');
  if (manifest.posts.length > 4) throw new Error("at most 4 posts per entry");

  const byId = new Map<string, Post>();
  for (const raw of manifest.posts) {
    const post = parsePost(raw);
    const seen = byId.get(post.id);
    // A repeat collapses; keep the spelling that carries the handle.
    if (!seen || (!seen.handle && post.handle)) byId.set(post.id, post);
  }
  const posts = [...byId.values()];
  const handles = new Set(posts.map((p) => p.handle).filter(Boolean));
  if (handles.size > 1) throw new Error(`posts must all be by one X account, saw: ${[...handles].join(", ")}`);

  const report = {
    competition: "boost-x-daily-20261218-2000",
    account: handles.size === 1 ? [...handles][0] : null,
    count: posts.length,
    staged: posts.length === 0,
    posts: posts.map((p) => p.url),
  };
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || process.env.OUTPUT_DIR || "/output";
  mkdirSync(outDir, { recursive: true });
  const reportText = JSON.stringify(report, null, 2) + "\n";
  writeFileSync(join(outDir, "report.json"), reportText);
  // Read back what landed on disk; a short or torn write must fail loudly.
  if (readFileSync(join(outDir, "report.json"), "utf8") !== reportText) {
    throw new Error("report.json read-back does not match what was written");
  }
  writeFileSync(join(outDir, "posts.txt"), posts.map((p) => p.url).join("\n") + (posts.length ? "\n" : ""));
  writeFileSync(
    join(outDir, "summary.txt"),
    posts.length === 0
      ? "staged: no posts named yet\n"
      : `${posts.length} post(s) by @${report.account}\n`,
  );
  console.log(JSON.stringify(report));
}

main();
