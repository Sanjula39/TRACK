import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");

if (!existsSync(standalone)) {
  console.error("Missing .next/standalone. Build did not produce a standalone app.");
  process.exit(1);
}

// Belt and braces: personal data and certificates must never be in the site folder.
for (const dir of ["data", "certificates"]) {
  rmSync(path.join(standalone, dir), { recursive: true, force: true });
}

mkdirSync(path.join(standalone, ".next"), { recursive: true });
cpSync(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"), {
  recursive: true,
});
if (existsSync(path.join(root, "public"))) {
  cpSync(path.join(root, "public"), path.join(standalone, "public"), {
    recursive: true,
  });
}
if (existsSync(path.join(root, ".env.local"))) {
  cpSync(path.join(root, ".env.local"), path.join(standalone, ".env.local"));
}
for (const file of ["web.config", "web.arr.config", "start-app.cmd"]) {
  cpSync(path.join(root, "deploy", "iis", file), path.join(standalone, file));
}
// IIS writes node's output here (see stdoutLogFile in web.config)
mkdirSync(path.join(standalone, "logs"), { recursive: true });

// TRACK's own Node (portable win-x64 node.exe), so the server's Node version doesn't matter.
const portableNode = path.join(root, "deploy", "iis", "node", "node.exe");
const hasNode = existsSync(portableNode);
if (hasNode) {
  mkdirSync(path.join(standalone, "node"), { recursive: true });
  cpSync(portableNode, path.join(standalone, "node", "node.exe"));
}

console.log("IIS app folder ready:");
console.log(standalone);
if (!hasNode) {
  console.warn(
    "\nNo deploy/iis/node/node.exe yet: put node.exe from the Node 22 win-x64 zip there and build again,\n" +
      "or copy it into the server folder as node\\node.exe. See docs/IIS_SETUP.md.",
  );
}
console.log("Copy the folder's contents to the IIS site folder. See docs/IIS_SETUP.md.");
