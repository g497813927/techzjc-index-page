#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const readJSON = file => JSON.parse(fs.readFileSync(file, "utf8"));
const lock = readJSON("package-lock.json");
if (lock.lockfileVersion !== 3 || !lock.packages?.[""]) {
  throw new Error("Expected an npm v3 lockfile with a root package");
}

// Use only installed packages in npm's production graph. In particular, the
// Docker build omits optional packages and platform-specific binaries vary.
function manifestAt(location, entry) {
  const [prefix, ...names] = location ? ("/" + location).split("/node_modules/") : [""];
  if (prefix || names.some(name => !/^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(name))) {
    throw new Error("Unexpected package location in lockfile");
  }
  const dir = path.join(root, location);
  const file = path.join(dir, "package.json");
  if (!fs.existsSync(dir) && (entry.optional || entry.devOptional)) return;
  if (fs.realpathSync(file) !== file || !fs.statSync(file).isFile()) {
    throw new Error("Expected an installed package manifest at " + location);
  }
  const pkg = readJSON(file);
  if (typeof pkg.name !== "string" || !pkg.name || pkg.name !== (entry.name ?? names.at(-1)) ||
      typeof pkg.version !== "string" || !pkg.version || pkg.version !== entry.version) {
    throw new Error("Package differs from lockfile at " + (location || "root"));
  }
  return pkg;
}

function repositoryUrl(repository) {
  const value = typeof repository === "string" ? repository : repository?.url;
  if (typeof value !== "string") return;
  const address = value.replace(/\/$/, "").replace(/\.git$/, "");
  const github = address.replace(/^(?:github:|git@github\.com:|(?:git\+)?(?:git|https?|ssh):\/\/(?:git@)?github\.com\/)/i, "");
  if (/^[\w.-]+\/[\w.-]+$/.test(github)) return "https://github.com/" + github;
  try {
    const url = new URL(address.replace(/^git\+/, ""));
    if (url.protocol === "https:" && !url.username && !url.password) {
      return url.origin + url.pathname;
    }
  } catch {
    // Unsupported repository shorthand has no safe public link.
  }
}

const noticeNames = [
  /^licen[cs]e(?:\.(?:md|txt|rst))?$/i,
  /^licen[cs]e[.-][\w.-]+$/i,
  /^copying(?:\.(?:md|txt|rst))?$/i,
  /^readme(?:\.(?:md|txt|rst))?$/i,
];

function noticeAt(location) {
  const dir = path.join(root, location);
  const files = fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => entry.name).sort();
  for (const pattern of noticeNames) {
    const file = files.find(name => pattern.test(name));
    if (file) return path.posix.join(location, file);
  }
}

function licenseLabel(pkg, file) {
  const declared = [pkg.license ?? pkg.licenses].flat()
    .map(value => typeof value === "string" ? value : value?.type)
    .filter(value => typeof value === "string" && value.trim())
    .map(value => value.trim());
  if (declared.length) return declared.join(", ");
  if (file && !/^readme/i.test(path.basename(file))) {
    return "SEE LICENSE IN " + path.basename(file);
  }
  return "NOASSERTION";
}

const packages = new Map();
for (const location of Object.keys(lock.packages).sort()) {
  const entry = lock.packages[location];
  // npm's devOptional includes optional production dependencies also used
  // for development. npm ci --omit=dev retains them when installed.
  if (entry.dev) continue;
  const pkg = manifestAt(location, entry);
  if (!pkg) continue;

  const { name, version } = pkg;
  const id = name + "@" + version;
  if (packages.has(id)) continue;
  const licenseFile = noticeAt(location);
  packages.set(id, {
    id, name, version,
    licenses: licenseLabel(pkg, licenseFile),
    licenseFile,
    repository: repositoryUrl(pkg.repository),
    licenseText: licenseFile ? fs.readFileSync(licenseFile, "utf8") : "",
  });
}

const result = [...packages.keys()].sort().map(id => packages.get(id));
fs.mkdirSync("public", { recursive: true });
fs.writeFileSync("public/LICENSES.json", JSON.stringify(result, null, 2) + "\n");
console.log("Wrote " + result.length + " license entries to public/LICENSES.json");
