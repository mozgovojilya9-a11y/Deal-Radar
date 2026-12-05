// Apple Silicon refuses to run a downloaded app whose signature is broken ("is damaged"). Without a paid
// Apple Developer ID, sign it ad-hoc: macOS then treats it as an app from an unidentified developer,
// which the user can open once via System Settings → Privacy & Security → "Open Anyway".
const { execFileSync } = require("node:child_process");
const path = require("node:path");

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== "darwin") return;
  const appPath = path.join(context.appOutDir, context.packager.appInfo.productFilename + ".app");
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" });
};
