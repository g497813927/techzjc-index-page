import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";

const file = "public/assets/external-links.json";
const expected = process.env.APPROVED_LINKS_SHA256;

// Only the main image receives the artifact digest from the checks job.
// A reused workspace may still contain an ignored file from an older build.
if (!expected) {
  rmSync(file, { force: true });
} else if (createHash("sha256").update(readFileSync(file)).digest("hex") !== expected) {
  throw new Error("External links differ from the approved release artifact");
}
