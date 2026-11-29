const DEFAULT_EMAIL_API_URL = 'https://api.resend.com/emails';

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

export function renderMaoVerificationEmail({ code, expiresMinutes = 10 }) {
  const safeCode = escapeHtml(code);
  const text = [
    'Mao. 私人信函', '',
    '你好，',
    '这是你的 MAOMAO 注册验证码：' + code,
    '验证码将在 ' + expiresMinutes + ' 分钟后失效。',
    '如果这不是你本人的操作，请忽略此邮件。',
    '', 'Mao.'
  ].join('\n');
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:32px 12px;background:#f7f7f9;color:#333;font-family:Arial,'PingFang SC','Microsoft YaHei',sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #ededf0;border-radius:18px;">
<tr><td style="padding:34px 34px 12px;text-align:center;color:#999;font-family:Georgia,serif;font-size:14px;letter-spacing:2px;">Mao.</td></tr>
<tr><td style="padding:8px 34px 0;text-align:center;"><div style="font-family:Georgia,'Songti SC',serif;font-size:27px;line-height:1.5;color:#222;">一封私人信函</div></td></tr>
<tr><td style="padding:18px 34px 0;font-size:14px;line-height:1.9;color:#555;">你好，<br>欢迎来到 MAOMAO。请使用下面的验证码完成邮箱验证，并继续创建你的账号。</td></tr>
<tr><td style="padding:24px 34px 20px;"><div style="padding:20px 12px;border:1px solid #e7e7ea;border-radius:12px;background:#fafafc;text-align:center;">
<div style="font-size:11px;letter-spacing:3px;color:#999;">EMAIL VERIFICATION</div>
<div style="padding-top:10px;font-family:Georgia,serif;font-size:34px;letter-spacing:8px;color:#222;">${safeCode}</div>
</div></td></tr>
<tr><td style="padding:0 34px 22px;font-size:12px;line-height:1.8;color:#888;">验证码将在 ${Number(expiresMinutes)} 分钟后失效。请勿将验证码转发给他人。若你没有申请注册，可以忽略这封邮件。</td></tr>
<tr><td style="padding:18px 34px 30px;border-top:1px solid #f0f0f2;text-align:right;font-family:cursive,Georgia,serif;font-size:19px;color:#555;">Mao.</td></tr>
</table></body></html>`;
  return { text, html };
}

export async function sendMaoVerificationEmail({ env = {}, fetchImpl = fetch, to, code }) {
  const apiKey = String(env.MAO_EMAIL_API_KEY || '').trim();
  const from = String(env.MAO_EMAIL_FROM || '').trim();
  const endpoint = String(env.MAO_EMAIL_API_URL || DEFAULT_EMAIL_API_URL).trim();
  if (!apiKey || !from) throw new Error('MAO_EMAIL_DELIVERY_NOT_CONFIGURED');
  let url;
  try { url = new URL(endpoint); } catch { throw new Error('MAO_EMAIL_DELIVERY_CONFIG_INVALID'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('MAO_EMAIL_DELIVERY_CONFIG_INVALID');
  const { text, html } = renderMaoVerificationEmail({ code, expiresMinutes: 10 });
  const response = await fetchImpl(url.toString(), {
    method: 'POST',
    headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: '你的 MAO 私人信函', html, text })
  });
  if (!response || !response.ok) throw new Error('MAO_EMAIL_DELIVERY_FAILED');
  return true;
}
