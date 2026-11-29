import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../account/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../account/account.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../account/account.js', import.meta.url), 'utf8');

test('public account entry contains required QQ email and one-time code fields', () => {
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /href="\/account\/account\.css/);
  assert.match(html, /src="\/account\/account\.js/);
  assert.match(html, /name="qqEmail"[^>]*required/);
  assert.match(html, /name="emailCode"[^>]*required/);
  assert.match(html, /id="sendEmailCodeButton"/);
  assert.match(html, /专属邀请码/);
  assert.match(html, /Mao\./);
});

test('account entry calls the real email verification, register, login and invite endpoints', () => {
  for (const path of [
    '/api/accounts/email-verification/send',
    '/api/accounts/register',
    '/api/accounts/login',
    '/api/accounts/me',
    '/api/accounts/invites/redeem'
  ]) assert.ok(js.includes(path), path);
  assert.match(js, /x-mao-account-context/);
  assert.match(js, /emailCode/);
  assert.match(js, /retryAfter/);
});

test('account entry uses the neutral MAO design system without gradient or external UI assets', () => {
  assert.match(css, /#ffffff/i);
  assert.match(css, /#f7f7f9/i);
  assert.match(css, /Georgia/);
  assert.doesNotMatch(css, /linear-gradient|radial-gradient/i);
  assert.doesNotMatch(html, /https?:\/\//i);
});
