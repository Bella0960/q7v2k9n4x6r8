import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const html = readFileSync(process.env.ENVELOPE_FIXTURE || 'envelope/envelope.html', 'utf8');
const source = html.slice(html.indexOf('  function askCharacterToReply()'),
  html.indexOf('  function deleteActiveLetter()'));

for (const action of ['askCharacterToReply', 'askCharacterForNewLetter']) {
  test(action + ' preserves the existing letter when required context fails', () => {
    const button = {disabled: false, textContent: 'Original'};
    const currentData = {letters: [{id: 'old', content: 'Keep'}]};
    const before = JSON.stringify(currentData);
    const PhoneAPI = {complete() { calls++; return Promise.resolve(''); }};
    const PhoneContext = {buildPhoneRoleContext() { throw new Error('private fixture'); }};
    let calls = 0;
    const toasts = [];
    runInNewContext(source + '\n' + action + '();', {
      currentData, currentRole: {name: 'Fixture'}, currentContactId: 'role',
      currentUserName: 'Me', activeLetterId: 'old', PhoneAPI, PhoneContext,
      window: {PhoneAPI, PhoneContext}, $: () => button, toast: text => toasts.push(text)
    });
    assert.equal(calls, 0);
    assert.equal(JSON.stringify(currentData), before);
    assert.equal(button.disabled, false);
    assert.equal(button.textContent, 'Original');
    assert.match(toasts[0], /资料/);
    assert.doesNotMatch(toasts[0], /private fixture/);
  });
}
