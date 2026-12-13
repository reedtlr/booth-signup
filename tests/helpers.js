'use strict';
// A predictable environment for tests: a fixed clock and counting ids.
function makeEnv(now) {
  let n = 0;
  const env = {
    now: now || '2026-12-20T12:00',
    nowIn: () => env.now,
    newId: (prefix) => prefix + '_' + String(++n).padStart(4, '0'),
    newToken: () => 'tok' + String(++n).padStart(4, '0') + 'xxxxxxxxxxxxxxxxxxxxxxxxxx'
  };
  return env;
}
module.exports = { makeEnv };
