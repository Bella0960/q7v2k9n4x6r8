
'use strict';
const $ = selector => document.querySelector(selector);
const glass = $('#glass');
const toastBox = $('#toast');
let activeForm = null;
let toastTimer = null;
let emailFull = '';
let avatarObjectUrl = '';

function notify(message){
  toastBox.textContent = message;
  toastBox.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('show'), 1700);
}
function closeGlass(restoreFocus = true){
  const previous = activeForm;
  glass.classList.remove('open');
  glass.setAttribute('aria-hidden','true');
  document.querySelectorAll('.form').forEach(form => {
    form.hidden = true;
    form.reset();
    const error = form.querySelector('.form-error');
    if(error) error.textContent = '';
  });
  activeForm = null;
  if(restoreFocus){
    const target = previous === 'name' ? $('#nameTrigger')
      : previous === 'email' ? $('#emailRow')
      : $('#passwordRow');
    target?.focus({preventScroll:true});
  }
}
function openGlass(kind){
  closeGlass(false);
  activeForm = kind;
  const config = {
    name:['ACCOUNT / IDENTITY','账户名称'],
    email:['ACCOUNT / CONTACT','邮箱绑定'],
    password:['ACCOUNT / SECURITY','修改密码']
  };
  $('#glassKicker').textContent = config[kind][0];
  $('#glassTitle').textContent = config[kind][1];
  const form = $('#'+kind+'Form');
  form.hidden = false;
  if(kind === 'name') $('#nameInput').value = $('#nameTrigger').textContent.trim();
  if(kind === 'email') $('#emailInput').value = emailFull;
  glass.classList.add('open');
  glass.setAttribute('aria-hidden','false');
  setTimeout(() => form.querySelector('input')?.focus({preventScroll:true}), 120);
}
$('#nameTrigger').addEventListener('click',() => openGlass('name'));
$('#emailRow').addEventListener('click',() => openGlass('email'));
$('#passwordRow').addEventListener('click',() => openGlass('password'));
$('#glassClose').addEventListener('click',() => closeGlass());
$('#glassBackdrop').addEventListener('click',() => closeGlass());
document.querySelectorAll('[data-cancel]').forEach(button => button.addEventListener('click',() => closeGlass()));
document.addEventListener('keydown',event => {
  if(event.key === 'Escape' && activeForm) closeGlass();
});

$('#nameForm').addEventListener('submit',event => {
  event.preventDefault();
  const value = $('#nameInput').value.trim();
  const error = $('#nameForm .form-error');
  if(value.length < 2 || value.length > 24){
    error.textContent = '请输入 2–24 个字符。';
    return;
  }
  $('#nameTrigger').textContent = value;
  closeGlass(false);
  notify('NAME UPDATED / PREVIEW');
});
$('#emailForm').addEventListener('submit',event => {
  event.preventDefault();
  const value = $('#emailInput').value.trim();
  const error = $('#emailForm .form-error');
  if(value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)){
    error.textContent = '请检查邮箱格式。';
    return;
  }
  emailFull = value;
  $('#emailValue').textContent = value
    ? value.replace(/^(.{1,2}).*(@.*)$/,'$1***$2')
    : '[ NOT BOUND ]';
  closeGlass(false);
  notify('EMAIL UPDATED / PREVIEW');
});
$('#passwordForm').addEventListener('submit',event => {
  event.preventDefault();
  const oldValue = $('#oldPassword').value;
  const newValue = $('#newPassword').value;
  const confirmValue = $('#confirmPassword').value;
  const error = $('#passwordForm .form-error');
  if(!oldValue){error.textContent = '请输入当前密码。';return;}
  if(newValue.length < 8){error.textContent = '新密码至少需要 8 位。';return;}
  if(newValue !== confirmValue){error.textContent = '两次输入的新密码不一致。';return;}
  closeGlass(false);
  notify('PASSWORD UPDATED / PREVIEW');
});

$('#avatarButton').addEventListener('click',() => $('#avatarInput').click());
$('#avatarInput').addEventListener('change',event => {
  const file = event.target.files?.[0];
  if(!file) return;
  if(!file.type.startsWith('image/')){notify('PLEASE SELECT AN IMAGE');event.target.value='';return;}
  if(file.size > 5*1024*1024){notify('IMAGE MUST BE UNDER 5 MB');event.target.value='';return;}
  const nextUrl = URL.createObjectURL(file);
  if(avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
  avatarObjectUrl = nextUrl;
  $('#avatarButton').style.backgroundImage = 'url("'+avatarObjectUrl+'")';
  notify('AVATAR UPDATED / PREVIEW');
  event.target.value = '';
});


let logoutArmed = false;
let logoutTimer = null;
const logoutButton = $('#logoutButton');
const logoutAction = $('#logoutAction');
logoutButton.addEventListener('click',() => {
  if(!logoutArmed){
    logoutArmed = true;
    logoutAction.textContent = '[ CONFIRM ]';
    $('#logoutButton .logout-main').textContent = 'CONFIRM LOG OUT';
    $('#logoutButton .logout-cn').textContent = '再次点击确认';
    clearTimeout(logoutTimer);
    logoutTimer = setTimeout(() => {
      logoutArmed = false;
      logoutAction.textContent = '[ LOG OUT ]';
      $('#logoutButton .logout-main').textContent = 'LOG OUT ARCHIVE';
      $('#logoutButton .logout-cn').textContent = '退出账号';
    },3000);
    return;
  }
  clearTimeout(logoutTimer);
  logoutArmed = false;
  logoutAction.textContent = '[ LOG OUT ]';
  $('#logoutButton .logout-main').textContent = 'LOG OUT ARCHIVE';
  $('#logoutButton .logout-cn').textContent = '退出账号';
  notify('LOG OUT / PREVIEW ONLY');
});

document.querySelectorAll('.revoke').forEach(button => {
  let timer = null;
  button.addEventListener('click',() => {
    if(button.dataset.confirm !== 'yes'){
      button.dataset.confirm = 'yes';
      button.textContent = '[ CONFIRM ]';
      clearTimeout(timer);
      timer = setTimeout(() => {
        button.dataset.confirm = '';
        button.textContent = '[ REVOKE ]';
      },3000);
      return;
    }
    clearTimeout(timer);
    button.closest('.device')?.remove();
    notify((button.dataset.kind === 'session' ? 'SESSION' : 'DEVICE') + ' REVOKED / PREVIEW');
  });
});
