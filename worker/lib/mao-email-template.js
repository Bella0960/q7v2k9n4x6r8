/**
 * MAO original private-letter verification email.
 * Sender display name is "Mao"; the letter signature is "Mao.".
 * The wax seal and verification ticket are built from email-safe tables and inline styles.
 * No remote images, fonts, trackers, or copied third-party branding.
 */
export function buildMaoVerificationEmail({ code, expiresMinutes = 5 } = {}) {
  const value = String(code || '');
  if (!/^\d{6}$/.test(value)) throw new TypeError('MAO verification code must be six digits');
  const minutes = Number.isInteger(expiresMinutes) && expiresMinutes > 0 ? expiresMinutes : 5;
  const subject = 'MAO｜一封私人信函';
  const digits = value.split('').map(digit =>
    '<td align="center" valign="middle" style="width:16.66%;padding:0 2px;color:#222;font-family:Georgia,serif;font-size:29px;line-height:1.2;">' +
      digit + '</td>'
  ).join('');

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
</head>
<body style="margin:0;padding:30px 14px;background:#f7f7f9;color:#171717;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e7e7eb;border-radius:20px;">
    <tr>
      <td style="padding:32px 30px 0;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
          <tr>
            <td align="left" style="color:#999ba2;font-size:10px;letter-spacing:2px;">MAO · PRIVATE LETTER</td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:28px 30px 0;">
        <table role="presentation" data-mao-component="wax-seal" aria-label="猫爪火漆印章" cellspacing="0" cellpadding="0" border="0" style="width:68px;height:68px;border:1px solid #e1e2e6;border-radius:50%;background:#f2f2f5;box-shadow:inset 0 0 0 5px #fff;">
          <tr>
            <td align="center" valign="middle">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="center" valign="bottom" style="padding:0 2px 5px;"><span style="display:block;width:8px;height:8px;border-radius:50%;background:#a7a9b1;"></span></td>
                  <td align="center" valign="bottom" style="padding:0 2px 8px;"><span style="display:block;width:8px;height:8px;border-radius:50%;background:#a7a9b1;"></span></td>
                  <td align="center" valign="bottom" style="padding:0 2px 8px;"><span style="display:block;width:8px;height:8px;border-radius:50%;background:#a7a9b1;"></span></td>
                  <td align="center" valign="bottom" style="padding:0 2px 5px;"><span style="display:block;width:8px;height:8px;border-radius:50%;background:#a7a9b1;"></span></td>
                </tr>
                <tr>
                  <td colspan="4" align="center" style="padding-top:1px;">
                    <span style="display:block;width:22px;height:17px;border-radius:48% 48% 44% 44%;background:#a7a9b1;"></span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:18px 26px 0;font-family:Georgia,'Songti SC','Noto Serif CJK SC',serif;font-size:25px;line-height:1.5;color:#222;">
        一封给你的私人信函
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:10px 34px 0;color:#777982;font-size:13px;line-height:1.95;">
        你好，欢迎来到 MAO。<br>
        请使用下面这张专属票券，完成邮箱确认。
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:26px 22px 0;">
        <table role="presentation" data-mao-component="verification-ticket" aria-label="验证码票券" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:380px;border:1px dashed #d7d8de;border-radius:15px;background:#fbfbfc;">
          <tr>
            <td style="padding:15px 20px 10px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" style="color:#999ba2;font-size:10px;letter-spacing:1.5px;">邮箱验证</td>
                  <td align="right" style="color:#a4a6ad;font-size:10px;">有效期 ${minutes} 分钟</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 18px 17px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>${digits}</tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0 19px;"><div style="height:1px;border-top:1px dashed #dedfe3;font-size:0;line-height:0;">&nbsp;</div></td>
          </tr>
          <tr>
            <td align="center" style="padding:10px 16px 13px;color:#999ba2;font-size:11px;line-height:1.7;">
              本次邮箱确认专用 · 请勿转发
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:17px 30px 0;color:#9698a0;font-size:11px;line-height:1.9;">
        验证码在 ${minutes} 分钟内有效。<br>
        请勿将验证码转发给任何人。
      </td>
    </tr>
    <tr>
      <td style="padding:27px 30px 0;"><div style="height:1px;background:#eeeeF0;font-size:0;line-height:0;">&nbsp;</div></td>
    </tr>
    <tr>
      <td style="padding:21px 30px 30px;">
        <p style="margin:0;color:#777982;font-size:12px;line-height:1.9;">
          如果这不是你发起的操作，可以忽略这封邮件。你的邮箱不会因此创建账号，也不会获得 MAO 的使用授权。
        </p>
        <p style="margin:22px 0 0;color:#333;font-family:'Snell Roundhand','Apple Chancery','Segoe Script','Brush Script MT',cursive;font-size:25px;font-style:normal;line-height:1.2;">
          Mao.
        </p>
      </td>
    </tr>
  </table>
  <p style="max-width:520px;margin:14px auto 0;text-align:center;color:#b0b1b7;font-size:10px;line-height:1.7;">
    这是一封由 MAO 自动发送的验证邮件，请勿直接回复。
  </p>
</body>
</html>`;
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
