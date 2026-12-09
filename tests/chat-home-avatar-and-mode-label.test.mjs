import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const home = readFileSync(new URL('../chat/chat/chat.html', import.meta.url), 'utf8');
const detail = readFileSync(new URL('../chat/chat/chat-detail.html', import.meta.url), 'utf8');
const profile = readFileSync(new URL('../profile/profile.html', import.meta.url), 'utf8');
const editor = readFileSync(new URL('../profile/edit-profile.html', import.meta.url), 'utf8');

function getEditorSaveHandler(context) {
  const start = editor.indexOf("document.getElementById('btnSave').addEventListener('click',");
  const end = editor.indexOf('\n    </script>', start);
  assert.ok(start >= 0 && end > start, 'actual profile save handler missing');
  runInNewContext(editor.slice(start, end), context);
}

test('avatar save in the retained editor rejects quota and silent persistence failures', () => {
  const old = JSON.stringify({avatar:'old',nickname:'小白',signature:'existing'});
  let stored = old;
  let save;
  const alerts = [];
  let back = 0;
  const button = {disabled:false,textContent:'保存修改',addEventListener(type,fn){save=fn;}};
  const env = {
    PROFILE_KEY:'myProfile', pendingAvatar:'new', pendingCover:'',
    loadProfile(){return JSON.parse(stored);},
    localStorage:{getItem(){return stored;},setItem(){throw new Error('quota');}},
    document:{getElementById(){return button;},querySelectorAll(){return [];}},
    alert(msg){alerts.push(msg);},
    setTimeout(fn){fn();},window:{history:{back(){back++;}}}
  };
  getEditorSaveHandler(env);
  save.call(button);
  assert.equal(stored,old); assert.equal(button.disabled,false); assert.equal(back,0);
  env.localStorage.setItem=()=>{};
  save.call(button);
  assert.equal(stored,old); assert.equal(button.disabled,false); assert.equal(back,0);
  assert.equal(alerts.length,2);
  env.localStorage.setItem=(key,value)=>{assert.equal(key,'myProfile');stored=value;};
  save.call(button);
  assert.equal(JSON.parse(stored).avatar,'new');
  assert.equal(JSON.parse(stored).signature,'existing');
  assert.equal(button.disabled,true); assert.equal(back,1);
});

test('retired home cards are absent; avatar editing and cover isolation stay functional', () => {
  assert.doesNotMatch(home, /id="(?:avatarBox|avatarInput|avatarBridge|profileModal|userHandle)"/);
  assert.doesNotMatch(home, /class="(?:r91-home-profile|floating-music-card)"/);
  assert.match(profile, /id="profileAvatar"/);
  assert.match(profile, /href="edit-profile\.html">\[ EDIT \]<\/a>/);
  assert.match(editor, /id="avatarInput"/);
  assert.match(editor, /id="avatarBox"/);
  assert.match(editor, /getElementById\('avatarInput'\)\.addEventListener\('change'/);
  for (const source of [profile,editor]) {
    assert.match(source, /document\.createElement\('img'\)/);
    assert.match(source, /avatarImg\.onerror/);
    assert.match(source, /replaceChildren\(avatarImg\)/);
    assert.match(source, /showDefaultAvatar\(\)/);
    assert.match(source, /avatarImg\.src = avatarUrl/);
  }
  assert.match(editor, /PROFILE_KEY = 'myProfile'/);
  assert.match(home, /PROFILE_KEY = 'myProfile'/);
  assert.match(home, /CHAT_LIST_COVER_KEY = 'chat_list_cover_v1'/);
  assert.match(home, /renderProfile\(\);\s*renderMomentsCover\(\);\s*renderChatList\(\)/);
});

test('minimal chat status uses presence indicators without arrows or active-system suffix', () => {
  assert.doesNotMatch(detail, /ONLINE · ACTIVE|NARRATION · ACTIVE|chat-mode-arrow|chat-mode-chevron|⌄/);
  assert.match(detail, /function setSingleChatTyping\(typing\)/);
  assert.match(detail, /chatStatusSub\.dataset\.presence = state/);
  assert.match(detail, /state === 'typing' \? '正在输入：' \+ .* : \(state === 'narration' \? '旁白' : \(isArchiveV19PrivateHeader\(\) \? \(archiveStatusTranslated \? '\[ 对话档案 \]' : 'ARCHIVE \/ CHAT'\) : '线上聊天'\)\)/);
  assert.doesNotMatch(detail, /\.chat-status-sub\.chat-mode-trigger\[data-presence="online"\]::before/);
  assert.match(detail, /data-chat-mode="online"[\s\S]*?<strong>线上聊天<\/strong>/);
  assert.match(detail, /data-chat-mode="offline-short"[\s\S]*?<strong>短线下 · 赴约<\/strong>/);
  assert.match(detail, /data-chat-mode="offline-long"[\s\S]*?<strong>长线下 · 小说<\/strong>/);
  assert.match(detail, /data-chat-mode="narration"[\s\S]*?<strong>旁白 \/ 动作描写<\/strong>/);
  for (const mode of ['online','offline-short','offline-long','narration','cancel']) {
    assert.ok(detail.includes('data-chat-mode="' + mode + '"'), 'lost ' + mode);
  }
  assert.match(detail, /const modeKey = 'chat_mode_' \+ currentCharacter\.id/);
});
