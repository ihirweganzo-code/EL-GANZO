import { Resend } from 'resend'

const apiKey = (process.env.RESEND_API_KEY || '').trim()
const resend = apiKey ? new Resend(apiKey) : null

const FROM = (process.env.RESEND_FROM || process.env.EMAIL_FROM || process.env.MAIL_FROM
  || 'Kindred <onboarding@resend.dev>').trim()
const APP_URL = (process.env.APP_URL || process.env.PUBLIC_URL
  || (process.env.NODE_ENV === 'production' ? 'http://localhost:3001' : 'http://localhost:5173')).replace(/\/+$/, '')

export const mailConfigured = Boolean(resend)

const escapeHtml = value => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;')

function layout(title, body) {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#eef1ff;font-family:Arial,Helvetica,sans-serif;color:#231f4e;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1ff;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;padding:32px;">
            <tr>
              <td>
                <div style="font-size:22px;font-weight:800;color:#231f4e;margin-bottom:20px;">Kindred</div>
                <h1 style="font-size:22px;margin:0 0 14px;color:#231f4e;">${escapeHtml(title)}</h1>
                ${body}
                <hr style="border:0;border-top:1px solid #e4e7f5;margin:26px 0 16px;" />
                <p style="font-size:12px;color:#6b6890;margin:0;">
                  You are receiving this email from Kindred, a community for meeting people through shared interests.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

function button(href, label) {
  return `<p style="margin:22px 0;">
    <a href="${escapeHtml(href)}" style="display:inline-block;background:#ff7a45;color:#231f4e;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;">${escapeHtml(label)}</a>
  </p>`
}

export async function sendMail({ to, subject, html, text }) {
  if (!resend) {
    console.warn(`[mail] RESEND_API_KEY is not set; skipped "${subject}" to ${to}.`)
    return { ok: false, skipped: true, error: 'Email delivery is not configured.' }
  }
  try {
    const { data, error } = await resend.emails.send({ from: FROM, to, subject, html, text })
    if (error) {
      console.error(`[mail] Resend rejected "${subject}" to ${to}:`, error.message || error)
      return { ok: false, error: error.message || 'Email delivery failed.' }
    }
    return { ok: true, id: data?.id || '' }
  } catch (err) {
    console.error(`[mail] Failed to send "${subject}" to ${to}:`, err?.message || err)
    return { ok: false, error: 'Email delivery failed.' }
  }
}

export function sendVerificationEmail(user, token) {
  const link = `${APP_URL}/verify?token=${encodeURIComponent(token)}`
  const html = layout('Confirm your email address', `
    <p style="font-size:15px;line-height:1.6;color:#352f76;">Hi ${escapeHtml(user.name)},</p>
    <p style="font-size:15px;line-height:1.6;color:#352f76;">Welcome to Kindred! Confirm your email address so you can recover your account and receive message notifications.</p>
    ${button(link, 'Verify my email')}
    <p style="font-size:13px;line-height:1.6;color:#6b6890;">This link expires in 24 hours. If the button does not work, paste this link into your browser:<br /><a href="${escapeHtml(link)}" style="color:#231f4e;word-break:break-all;">${escapeHtml(link)}</a></p>
    <p style="font-size:13px;line-height:1.6;color:#6b6890;">If you did not create this account, you can ignore this email.</p>
  `)
  const text = `Hi ${user.name},\n\nConfirm your Kindred email address:\n${link}\n\nThis link expires in 24 hours.`
  return sendMail({ to: user.email, subject: 'Confirm your Kindred email address', html, text })
}

export function sendWelcomeEmail(user) {
  const link = `${APP_URL}/`
  const html = layout(`Welcome to Kindred, ${user.name}!`, `
    <p style="font-size:15px;line-height:1.6;color:#352f76;">Thanks for joining Kindred. Your interests are set and other members are waiting to connect with you.</p>
    <p style="font-size:15px;line-height:1.6;color:#352f76;">Find people who share what you love, send a message, and start a conversation.</p>
    ${button(link, 'Open Kindred')}
    <p style="font-size:13px;line-height:1.6;color:#6b6890;">You can turn message notification emails off from your account later.</p>
  `)
  const text = `Hi ${user.name},\n\nWelcome to Kindred! Open the app to start meeting people who share your interests:\n${link}`
  return sendMail({ to: user.email, subject: `Welcome to Kindred, ${user.name}!`, html, text })
}

export function sendPasswordResetEmail(user, token) {
  const link = `${APP_URL}/reset?token=${encodeURIComponent(token)}`
  const html = layout('Reset your Kindred password', `
    <p style="font-size:15px;line-height:1.6;color:#352f76;">Hi ${escapeHtml(user.name)},</p>
    <p style="font-size:15px;line-height:1.6;color:#352f76;">We received a request to reset your password. Choose a new password using the button below.</p>
    ${button(link, 'Reset my password')}
    <p style="font-size:13px;line-height:1.6;color:#6b6890;">This link expires in 1 hour and can only be used once. If you did not ask to reset your password, you can ignore this email; your password will stay the same.</p>
    <p style="font-size:13px;line-height:1.6;color:#6b6890;">If the button does not work, paste this link into your browser:<br /><a href="${escapeHtml(link)}" style="color:#231f4e;word-break:break-all;">${escapeHtml(link)}</a></p>
  `)
  const text = `Hi ${user.name},\n\nReset your Kindred password:\n${link}\n\nThis link expires in 1 hour. If you did not request this, ignore this email.`
  return sendMail({ to: user.email, subject: 'Reset your Kindred password', html, text })
}

export function sendMessageNotificationEmail(toUser, fromUser, message) {
  const link = `${APP_URL}/`
  const preview = message.text.length > 300 ? `${message.text.slice(0, 297)}...` : message.text
  const html = layout(`${fromUser.name} sent you a message`, `
    <p style="font-size:15px;line-height:1.6;color:#352f76;">Hi ${escapeHtml(toUser.name)},</p>
    <p style="font-size:15px;line-height:1.6;color:#352f76;"><strong>${escapeHtml(fromUser.name)}</strong> wrote to you on Kindred:</p>
    <blockquote style="margin:0;padding:12px 16px;background:#eef1ff;border-left:4px solid #ff7a45;border-radius:8px;font-size:15px;line-height:1.6;color:#231f4e;white-space:pre-wrap;">${escapeHtml(preview)}</blockquote>
    ${button(link, 'Reply on Kindred')}
    <p style="font-size:13px;line-height:1.6;color:#6b6890;">You received this because you were away from Kindred when the message arrived.</p>
  `)
  const text = `Hi ${toUser.name},\n\n${fromUser.name} sent you a message on Kindred:\n\n${preview}\n\nReply here: ${link}`
  return sendMail({ to: toUser.email, subject: `${fromUser.name} sent you a message on Kindred`, html, text })
}
