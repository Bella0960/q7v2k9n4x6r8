/**
 * MAO original private-letter verification email.
 * Sender display name is "Mao"; the letter signature is "Mao.".
 * No remote images, fonts, trackers, or copied third-party branding.
 */
export function buildMaoVerificationEmail({ code, expiresMinutes = 5 } = {}) {
  const value = String(code || '');
  if (!/^\d{6}$/.test(value)) throw new TypeError('MAO verification code must be six digits');
  const minutes = Number.isInteger(expiresMinutes) && expiresMinutes > 0 ? expiresMinutes : 5;
  const subject = 'MAO｜一封私人信函';
  const cells = value.split('').map(digit =>
    '<td align="center" valign="middle" style="width:42px;height:48px;border:1px solid #e5e5e8;border-radius:9px;background:#fff;color:#171717;font-family:Georgia,serif;font-size:24px;line-height:48px;">' + digit + '</td>'
  ).join('<td style="width:6px;font-size:0;line-height:0;">&nbsp;</td>');
  const html = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:32px 14px;background:#f7f7f9;color:#171717;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e9e9ec;border-radius:18px;">
    <tr><td style="padding:34px 30px 12px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
        <td align="left" style="color:#999ba2;font-size:10px;letter-spacing:2px;">MAO · PRIVATE LETTER</td>
        <td align="right" style="color:#b1b2b8;font-family:Georgia,serif;font-size:13px;">No. 001</td>
      </tr></table>
    </td></tr>
    <tr><td align="center" style="padding:18px 30px 10px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="width:58px;height:58px;border:1px solid #e5e5e8;border-radius:50%;background:#fafafa;">
        <tr>
          <td align="center" valign="middle" style="padding-top:10px;"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:#aeb0b7;"></span></td>
          <td align="center" valign="middle" style="padding-top:3px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#aeb0b7;"></span></td>
          <td align="center" valign="middle" style="padding-top:10px;"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:#aeb0b7;"></span></td>
        </tr>
        <tr><td colspan="3" align="center" valign="top" style="padding-top:1px;"><span style="display:inline-block;width:22px;height:15px;border-radius:12px 12px 10px 10px;background:#aeb0b7;"></span></td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:8px 30px 0;font-family:Georgia,'Songti SC',serif;font-size:25px;line-height:1.45;color:#222;">一封给你的私人信函</td></tr>
    <tr><td align="center" style="padding:12px 34px 0;color:#777982;font-size:13px;line-height:1.9;">你好，欢迎来到 MAO。<br>请使用下面的验证码，完成邮箱确认。</td></tr>
    <tr><td align="center" style="padding:26px 22px 12px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="border:1px dashed #d8d9de;border-radius:13px;background:#fbfbfc;padding:14px 10px;">
        <tr>${cells}</tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:8px 28px 0;color:#9698a0;font-size:11px;line-height:1.8;">验证码在 ${minutes} 分钟内有效。<br>请勿将验证码转发给任何人。</td></tr>
    <tr><td style="padding:28px 30px 0;"><div style="height:1px;background:#eeeeF0;"></div></td></tr>
    <tr><td style="padding:22px 30px 30px;">
      <p style="margin:0;color:#777982;font-size:12px;line-height:1.9;">如果这不是你发起的操作，可以忽略这封邮件。你的邮箱不会因此创建账号，也不会获得 MAO 的使用授权。</p>
      <p style="margin:22px 0 0;color:#333;font-family:Georgia,'Songti SC',serif;font-size:20px;font-style:italic;">Mao.</p>
      <p style="margin:7px 0 0;color:#b0b1b7;font-size:9px;letter-spacing:1.5px;">A PRIVATE SPACE, MADE WITH CARE</p>
    </td></tr>
  </table>
  <p style="max-width:520px;margin:15px auto 0;text-align:center;color:#b0b1b7;font-size:10px;line-height:1.7;">这是一封由 MAO 自动发送的验证邮件，请勿直接回复。</p>
</body></html>`;
  const text = [
    'MAO · 一封私人信函',
    '',
    '你好，欢迎来到 MAO。',
    '你的邮箱验证码是：' + value,
    '验证码在 ' + minutes + ' 分钟内有效，请勿转发给任何人。',
    '',
    '如果这不是你发起的操作，可以忽略这封邮件。',
    '邮箱验证不会自动创建账号，也不会授予 MAO 使用资格。',
    '',
    'Mao.'
  ].join('\n');
  return { subject, html, text };
}
