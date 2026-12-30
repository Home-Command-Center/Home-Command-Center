import test from "node:test";
import assert from "node:assert/strict";
import { cleanRecoveryCode, newRecoveryCode } from "./recovery.mjs";

test("recovery codes are long, grouped and different every time", () => {
  const codes = Array.from({ length: 200 }, newRecoveryCode);
  for (const code of codes)
    assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(new Set(codes).size, codes.length);
});

test("a code can be typed back in any case, spacing and with lookalikes", () => {
  assert.equal(cleanRecoveryCode("ab0d-1fgh"), "AB0D1FGH");
  assert.equal(cleanRecoveryCode(" abod  ifgh "), "AB0D1FGH");
  assert.equal(cleanRecoveryCode("ABOD-LFGH"), "AB0D1FGH");
  const code = newRecoveryCode();
  assert.equal(
    cleanRecoveryCode(code.toLowerCase().replaceAll("-", " ")),
    cleanRecoveryCode(code),
  );
  for (const bad of [undefined, null, 5, {}, []])
    assert.equal(cleanRecoveryCode(bad), "");
});
