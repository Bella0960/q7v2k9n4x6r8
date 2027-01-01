import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const home = readFileSync(new URL('../chat/chat/chat.html', import.meta.url), 'utf8');
const detail = readFileSync(new URL('../chat/chat/chat-detail.html', import.meta.url), 'utf8');
const profile = readFileSync(new URL('../profile/profile.html', import.meta.url), 'utf8');
const editor = readFileSync(new URL('../chat/v21/r21.html', import.meta.url), 'utf8');
const editorRedirect = readFileSync(new URL('../profile/edit-profile.html',import.meta.url),'utf8');
const maskSource = readFileSync(new URL('../shared/js/mask.js',import.meta.url),'utf8');
const nav = readFileSync(new URL('../shared/js/nav.js',import.meta.url),'utf8');

test('avatar save in the canonical editor rejects quota and silent persistence failures', () => {
  const old=JSON.stringify({avatar:'old',nickname:'小白',signature:'existing'});
  const initial=new Map([['myProfile',old],['active_mask_id','a'],['user_masks',JSON.stringify([{id:'a',nickname:'小白',avatar:'old',signature:'existing',updatedAt:1}])]]);
  const items=new Map(initial);let failure='quota';
  const env={Date,localStorage:{getItem:k=>items.get(k)??null,setItem(k,v){if(k==='myProfile'&&failure==='quota')throw Error('quota');if(k==='myProfile'&&failure==='silent')return;items.set(k,String(v));},removeItem:k=>items.delete(k)}};
  runInNewContext(maskSource,env);
  const system=env.MaskSystem;
  const save=()=>system.savePersonalRecord({avatar:'new',avatarUrl:'new',portrait:'new'},'a','a',old,1);
  assert.equal(save(),false);assert.deepEqual(items,initial);
  failure='silent';assert.equal(save(),false);assert.deepEqual(items,initial);
  failure='';assert.equal(save(),true);assert.equal(JSON.parse(items.get('myProfile')).avatar,'new');
  assert.equal(JSON.parse(items.get('myProfile')).signature,'existing');
  assert.match(editor,/if\(!window\.MaskSystem\?\.savePersonalRecord\([\s\S]*?return toast\('资料未保存/);
});

test('retired home cards are absent; avatar editing and cover isolation stay functional', () => {
  assert.doesNotMatch(home, /id="(?:avatarBox|avatarInput|avatarBridge|profileModal|userHandle)"/);
  assert.doesNotMatch(home, /class="(?:r91-home-profile|floating-music-card)"/);
  assert.match(profile, /id="profileAvatar"/);
  assert.doesNotMatch(profile,/href="edit-profile\.html">\[ EDIT \]<\/a>/);
  assert.match(nav,/action\('\[ 个人资料 \]'/);
  assert.ok(editorRedirect.length<450&&editorRedirect.includes('r21.html?page=editRecord'));
  assert.match(editor,/id="recordPortrait"/);assert.match(editor,/id="recordCover"/);
  assert.match(editor,/pickRecordImage\('portrait'\)/);assert.match(editor,/function pickRecordImage\(kind\)/);
  assert.match(editor,/f\.onchange=\(\)=>/);assert.match(editor,/recordCompressImage\(file,isPortrait\?200:600/);
  assert.match(editor,/PhoneStorage\?\.isRetiredBuiltinAvatar\?\.\(avatarRaw\)/);
  assert.match(editor,/localStorage\.getItem\('myProfile'\)/);
  assert.match(editor,/patch\.avatar=avatarRaw;patch\.avatarUrl=avatarRaw;patch\.portrait=avatarRaw/);
  assert.match(profile,/document\.createElement\('img'\)/);
  assert.match(profile,/avatarImg\.onerror/);
  assert.match(profile,/replaceChildren\(avatarImg\)/);
  assert.match(profile,/showDefaultAvatar\(\)/);
  assert.match(home,/PROFILE_KEY = 'myProfile'/);
  assert.match(home,/CHAT_LIST_COVER_KEY = 'chat_list_cover_v1'/);
  assert.match(home,/renderProfile\(\);\s*renderMomentsCover\(\);\s*renderChatList\(\)/);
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
