"use strict";
// The one redaction of command text in the engine (spec S1 goal 4), the same table as board/redact.py: run before any cut.
const VALUE = String.raw`(?=\S)(?:'"'"'.*?(?:'"'"'|$)|'\\''.*?(?:'\\''|$)|"(?:\\.|[^"\\])*(?:"|$)|'[^']*(?:'|$))?\S*`;
const FLAGS = "token|password|passwd|secret|api-key|api_key";
const PATTERNS = [
  [/("[A-Za-z0-9_-]*(?:token|secret|password|passwd|authorization|api[_-]?key)[A-Za-z0-9_-]*"\s*:\s*)"(?:\\.|[^"\\])*"/gi, '$1"***"'],
  [/(authorization:\s*(?:(?:bearer|basic|token|digest)\s+)?)(?!(?:bearer|basic|token|digest)\s)[^\s"'][^"'\r\n]*/gi, "$1***"],
  [/\b((?:token|secret|password|passwd|api[ _-]?key)\s*(?:is|=|:)\s*)(?=[A-Za-z0-9_./+=-]*\d)[A-Za-z0-9_./+=-]{16,}/gi, "$1***"],
  [new RegExp(String.raw`(--(?:[a-z0-9_]+-)*(?:${FLAGS})\s+)(?!-)` + VALUE, "g"), "$1***"],
  [new RegExp(String.raw`(--(?:[a-z0-9_]+-)*(?:${FLAGS})=)` + VALUE, "g"), "$1***"],
  [new RegExp(String.raw`\b(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{10,}` +
    String.raw`|xox[bp]-[A-Za-z0-9-]{10,}|[MNO][A-Za-z0-9_-]{23,25}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,38})`, "g"), "***"],
  [new RegExp(String.raw`(Bearer\s+)` + VALUE, "g"), "$1***"],
  [new RegExp(String.raw`\b([A-Za-z0-9_]*(?:TOKEN|KEY|SECRET|PASS)[A-Za-z0-9_]*=)` + VALUE, "g"), "$1***"],
  [/(:\/\/[^/\s:]*:)\S*@/g, "$1***@"],
];

function redact(s) {
  let out = String(s ?? "");
  for (const [rx, sub] of PATTERNS) out = out.replace(rx, sub);
  return out;
}

module.exports = { redact, PATTERNS };
