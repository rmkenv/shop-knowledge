// Run: node --experimental-strip-types tests/totp.mjs   (checks RFC 6238 vectors, replay protection, sealing, CSV, matching)
import assert from "node:assert/strict";
const { codeAt, verifyCode, newSecret } = await import("../lib/totp.ts");
const { seal, unseal } = await import("../lib/crypto.ts");
const { parseCsv } = await import("../lib/csvparse.ts");
const { matchAsset } = await import("../lib/assetmatch.ts");
// RFC 6238 Appendix B, SHA-1, secret "12345678901234567890" in base32. 8-digit values end with our 6 digits.
const S = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
assert.equal(codeAt(S, Math.floor(59 / 30)), "287082");
assert.equal(codeAt(S, Math.floor(1111111109 / 30)), "081804");
assert.equal(codeAt(S, Math.floor(20000000000 / 30)), "353130");
const now = 1111111109 * 1000, step = Math.floor(now / 30000);
assert.equal(verifyCode(S, "081804", null, now), step);
assert.equal(verifyCode(S, "081804", step, now), null, "replay refused");
assert.equal(verifyCode(S, "000000", null, now), null);
assert.equal(verifyCode(S, "08 1804", null, now), step, "spaces ok");
assert.equal(newSecret().length, 32);
process.env.AUTH_SECRET = "x".repeat(32);
const s = seal("hello"); assert.equal(unseal(s), "hello"); assert.notEqual(s, seal("hello"));
assert.throws(() => unseal(s.slice(0, -2) + "AA"));
assert.deepEqual(parseCsv('﻿tag,name\r\n"A-1","Pump, ""big"""\n\nB2;x\n'), [["tag", "name"], ["A-1", 'Pump, "big"']].concat([["B2;x"]]));
const reg = [{ id: "1", tag: "AHU-03", name: "Air Handler 3 Library" }, { id: "2", tag: "CH-2", name: "Chiller 2", aliases: ["Big Trane"] },
  { id: "3", tag: "P-101", name: "Chilled water pump 1" }, { id: "4", tag: "P-102", name: "Chilled water pump 2" }];
assert.equal(matchAsset("ahu3", reg)?.id, "1");
assert.equal(matchAsset("AHU 03", reg)?.id, "1");
assert.equal(matchAsset("the big trane", reg)?.id, "2");
assert.equal(matchAsset("chiller CH-2 in the basement", reg)?.id, "2");
assert.equal(matchAsset("chilled water pump", reg), null, "ambiguous stays unlinked");
assert.equal(matchAsset("chw pump 1", reg), null);
assert.equal(matchAsset("zamboni", reg), null);
console.log("ok");
