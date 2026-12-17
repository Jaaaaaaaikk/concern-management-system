import nodemailer from 'nodemailer'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

let cachedTransport

function getTransport() {
  const host = process.env.SMTP_HOST?.trim()
  const port = Number(process.env.SMTP_PORT || 587)
  const user = process.env.SMTP_USER?.trim()
  const password = process.env.SMTP_PASSWORD

  if (!host || !user || !password || !Number.isInteger(port) || port < 1) {
    return null
  }

  if (!cachedTransport) {
    cachedTransport = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port === 587,
      auth: { user, pass: password },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000
    })
  }

  return cachedTransport
}

function normalizeOrganizationName(name) {
  return String(name || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[().]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function getOrganizationEmailConfig(organizationName) {
  const normalizedName = normalizeOrganizationName(organizationName)
  const organizationRoutes = [
    {
      names: ['engineering department', 'engineering'],
      recipient: process.env.CONCERN_EMAIL_ENGINEERING
    },
    {
      names: ['safety and security ssi', 'ehss'],
      recipient: process.env.CONCERN_EMAIL_EHSS
    },
    {
      names: ['ict department', 'ict'],
      recipient: process.env.CONCERN_EMAIL_ICT
    }
  ]

  return organizationRoutes.find(route => route.names.includes(normalizedName))?.recipient?.trim() || ''
}

function parseEmailList(value) {
  return String(value || '')
    .split(/[;,\s]+/)
    .map(address => address.trim())
    .filter(address => /^[^\s@,;]+@felcriscentrale\.com$/i.test(address))
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character])
}

function getSignInUrl() {
  const baseUrl = process.env.APP_BASE_URL?.trim()
  if (!baseUrl) return ''

  try {
    const url = new URL(baseUrl)
    if (!['http:', 'https:'].includes(url.protocol)) return ''
    return new URL('/login', url).toString()
  } catch {
    return ''
  }
}

export async function sendConcernCreatedEmail({
  concernNumber,
  title,
  description,
  priority,
  organizationName,
  creatorName
}) {
  const transport = getTransport()
  const from = process.env.SMTP_FROM?.trim()
  const testRecipient = process.env.CONCERN_EMAIL_TEST_TO?.trim()
  const departmentRecipient = getOrganizationEmailConfig(organizationName)
  const recipient = testRecipient || departmentRecipient

  if (!transport || !from || !recipient) {
    console.warn('Concern email not sent: SMTP or recipient configuration is incomplete.')
    return false
  }

  // Test delivery is isolated from executives; CC is enabled only on production routing.
  const cc = testRecipient
    ? []
    : [...new Set(parseEmailList(process.env.CONCERN_EMAIL_CC))]
        .filter(address => address.toLowerCase() !== recipient.toLowerCase())

  const signInUrl = getSignInUrl()
  const logoAttachment = await getLogoAttachment()
  const safePriority = String(priority || 'medium').toLowerCase()
  const priorityColor = safePriority === 'urgent'
    ? '#b42318'
    : safePriority === 'high'
      ? '#b54708'
      : '#175cd3'
  const subject = `[New Concern] ${concernNumber}: ${title}`
  const text = [
    `A new concern has been assigned to ${organizationName}.`,
    '',
    `Concern: ${concernNumber}`,
    `Title: ${title}`,
    `Priority: ${safePriority.toUpperCase()}`,
    'Status: Pending',
    `Submitted by: ${creatorName}`,
    '',
    'Description:',
    description,
    ...(signInUrl ? ['', `To review and take action on this concern, sign in to the Concern Management System: ${signInUrl}`] : []),
    '',
    'This is an automated notification. Please do not reply to this email.'
  ].join('\n')
  const html = `
    <!doctype html>
    <html lang="en">
      <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
      <body style="margin:0;padding:0;background-color:#f3f5f9;font-family:Arial,Helvetica,sans-serif;color:#172033;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f5f9;padding:32px 12px;">
          <tr><td align="center">
            <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e4e7ec;border-radius:12px;overflow:hidden;">
              <tr><td style="padding:18px 32px;background-color:#ffffff;border-bottom:1px solid #e4e7ec;">
                ${logoAttachment ? '<img src="cid:felcris-centrale-logo" width="190" height="36" alt="Felcris Centrale" style="display:block;width:190px;height:36px;border:0;outline:none;text-decoration:none;">' : '<p style="margin:0;font-size:17px;font-weight:700;color:#123b63;">Felcris Centrale</p>'}
              </td></tr>
              <tr><td style="padding:18px 32px;background-color:#123b63;color:#ffffff;">
                <h1 style="margin:0;font-size:20px;line-height:1.35;font-weight:700;color:#ffffff;">Concern Management System</h1>
              </td></tr>
              <tr><td style="padding:30px 32px 12px;">
                <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.7px;text-transform:uppercase;color:#175cd3;">New concern assigned</p>
                <h2 style="margin:0;font-size:23px;line-height:1.35;color:#172033;">${escapeHtml(organizationName)}</h2>
                <p style="margin:10px 0 0;font-size:15px;line-height:1.6;color:#475467;">A new concern has been submitted and is waiting for your team’s attention.</p>
              </td></tr>
              <tr><td style="padding:18px 32px 8px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;border-collapse:collapse;">
                  <tr><td width="36%" style="width:36%;padding:12px 0;border-bottom:1px solid #eaecf0;font-size:13px;color:#667085;">Concern number</td><td style="padding:12px 0;border-bottom:1px solid #eaecf0;font-size:14px;font-weight:700;color:#172033;word-wrap:break-word;">${escapeHtml(concernNumber)}</td></tr>
                  <tr><td width="36%" style="width:36%;padding:12px 0;border-bottom:1px solid #eaecf0;font-size:13px;color:#667085;">Title</td><td style="padding:12px 0;border-bottom:1px solid #eaecf0;font-size:14px;font-weight:600;color:#172033;word-wrap:break-word;">${escapeHtml(title)}</td></tr>
                  <tr><td width="36%" style="width:36%;padding:12px 0;border-bottom:1px solid #eaecf0;font-size:13px;color:#667085;">Priority</td><td style="padding:12px 0;border-bottom:1px solid #eaecf0;font-size:14px;font-weight:700;color:${priorityColor};">${escapeHtml(safePriority.toUpperCase())}</td></tr>
                  <tr><td width="36%" style="width:36%;padding:12px 0;border-bottom:1px solid #eaecf0;font-size:13px;color:#667085;">Status</td><td style="padding:12px 0;border-bottom:1px solid #eaecf0;font-size:14px;color:#172033;">Pending</td></tr>
                  <tr><td width="36%" style="width:36%;padding:12px 0;font-size:13px;color:#667085;">Submitted by</td><td style="padding:12px 0;font-size:14px;color:#172033;word-wrap:break-word;">${escapeHtml(creatorName)}</td></tr>
                </table>
              </td></tr>
              <tr><td style="padding:16px 32px 24px;">
                <h3 style="margin:0 0 10px;font-size:15px;color:#172033;">Description</h3>
                <div style="padding:16px;background-color:#f8fafc;border:1px solid #eaecf0;border-radius:8px;font-size:14px;line-height:1.65;color:#344054;white-space:pre-line;word-wrap:break-word;overflow-wrap:anywhere;">${escapeHtml(description)}</div>
              </td></tr>
              ${signInUrl ? `<tr><td style="padding:0 32px 28px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;color:#475467;">
                To review and take action on this concern, <a href="${escapeHtml(signInUrl)}" target="_blank" style="color:#175cd3;text-decoration:underline;font-weight:700;">sign in to the Concern Management System &rarr;</a>
              </td></tr>` : ''}
              <tr><td style="padding:20px 32px;background-color:#f8fafc;border-top:1px solid #eaecf0;">
                <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:#667085;">This is an automated notification from the Concern Management System. Please do not reply to this email.</p>
                <p style="margin:0;font-size:12px;line-height:1.6;color:#98a2b3;">Use the sign-in link above to review or follow up.</p>
              </td></tr>
            </table>
          </td></tr>
        </table>
      </body>
    </html>
  `

  await transport.sendMail({
    from: { name: 'Concern Management System', address: from },
    to: recipient,
    ...(cc.length > 0 ? { cc } : {}),
    subject,
    text,
    html,
    attachments: logoAttachment ? [logoAttachment] : [],
    headers: { 'Auto-Submitted': 'auto-generated' }
  })
  return true
}

export async function sendConcernLateEmail({
  concernNumber,
  title,
  description,
  priority,
  organizationName,
  createdAt
}) {
  const transport = getTransport()
  const from = process.env.SMTP_FROM?.trim()
  const testRecipient = process.env.CONCERN_EMAIL_TEST_TO?.trim()
  const departmentRecipient = getOrganizationEmailConfig(organizationName)
  const recipient = testRecipient || departmentRecipient
  const cc = testRecipient
    ? []
    : [...new Set(parseEmailList(process.env.CONCERN_EMAIL_CC))]
        .filter(address => address.toLowerCase() !== recipient?.toLowerCase())

  if (!transport || !from || !recipient) {
    console.warn('Late concern email not sent: SMTP or receiving-organization email configuration is incomplete.')
    return false
  }

  const signInUrl = getSignInUrl()
  const safePriority = String(priority || 'medium').toUpperCase()
  const submittedAt = formatSubmittedAt(createdAt)
  const subject = `[Late Concern] ${concernNumber}: no response within 30 minutes`
  const text = [
    `The concern assigned to ${organizationName} has exceeded the 30-minute initial-response target.`,
    '',
    `Concern: ${concernNumber}`,
    `Title: ${title}`,
    `Priority: ${safePriority}`,
    `Submitted: ${submittedAt}`,
    '',
    'Description:',
    description,
    ...(signInUrl ? ['', `Review and update this concern: ${signInUrl}`] : []),
    '',
    'This is an automated notification. Please do not reply to this email.'
  ].join('\n')
  const logoAttachment = await getLogoAttachment()
  const html = `
    <!doctype html>
    <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
    <body style="margin:0;padding:24px 12px;background:#f3f5f9;font-family:Arial,Helvetica,sans-serif;color:#172033;">
      <table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e4e7ec;">
        <tr><td style="padding:16px 28px;border-bottom:1px solid #e4e7ec;">${logoAttachment ? '<img src="cid:felcris-centrale-logo" width="190" height="36" alt="Felcris Centrale" style="display:block;width:190px;height:36px;border:0;">' : '<strong style="color:#123b63;">Felcris Centrale</strong>'}</td></tr>
        <tr><td style="padding:18px 28px;background:#123b63;color:#ffffff;font-size:20px;font-weight:bold;">Concern Management System</td></tr>
        <tr><td style="padding:28px;">
          <p style="margin:0 0 8px;color:#b42318;font-size:13px;font-weight:bold;letter-spacing:.6px;text-transform:uppercase;">30-minute response target exceeded</p>
          <h1 style="margin:0 0 10px;font-size:22px;line-height:1.35;">${escapeHtml(organizationName)}</h1>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#475467;">No response was recorded within 30 minutes. Please review this concern as soon as possible. Its late-response flag remains visible even after work begins.</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;border-collapse:collapse;">
            <tr><td width="36%" style="width:36%;padding:10px 0;border-bottom:1px solid #eaecf0;color:#667085;font-size:13px;">Concern number</td><td style="padding:10px 0;border-bottom:1px solid #eaecf0;font-weight:bold;word-wrap:break-word;">${escapeHtml(concernNumber)}</td></tr>
            <tr><td width="36%" style="width:36%;padding:10px 0;border-bottom:1px solid #eaecf0;color:#667085;font-size:13px;">Title</td><td style="padding:10px 0;border-bottom:1px solid #eaecf0;font-weight:600;word-wrap:break-word;">${escapeHtml(title)}</td></tr>
            <tr><td width="36%" style="width:36%;padding:10px 0;border-bottom:1px solid #eaecf0;color:#667085;font-size:13px;">Priority</td><td style="padding:10px 0;border-bottom:1px solid #eaecf0;color:#b42318;font-weight:bold;">${escapeHtml(safePriority)}</td></tr>
            <tr><td width="36%" style="width:36%;padding:10px 0;color:#667085;font-size:13px;">Submitted</td><td style="padding:10px 0;word-wrap:break-word;">${escapeHtml(submittedAt)}</td></tr>
          </table>
          <h2 style="margin:22px 0 8px;font-size:15px;">Description</h2>
          <div style="padding:14px;background:#f8fafc;border:1px solid #eaecf0;font-size:14px;line-height:1.65;white-space:pre-line;word-wrap:break-word;">${escapeHtml(description)}</div>
          ${signInUrl ? `<p style="margin:22px 0 0;font-size:14px;line-height:1.6;">Review and update this concern in the <a href="${escapeHtml(signInUrl)}" style="color:#175cd3;font-weight:bold;text-decoration:underline;">Concern Management System &rarr;</a></p>` : ''}
        </td></tr>
        <tr><td style="padding:18px 28px;background:#f8fafc;border-top:1px solid #eaecf0;color:#667085;font-size:12px;line-height:1.6;">Automated notification${testRecipient ? ' (test delivery)' : ''}. Please do not reply to this email.</td></tr>
      </table>
    </body></html>
  `

  await transport.sendMail({
    from: { name: 'Concern Management System', address: from },
    to: recipient,
    ...(cc.length > 0 ? { cc } : {}),
    subject,
    text,
    html,
    attachments: logoAttachment ? [logoAttachment] : [],
    headers: { 'Auto-Submitted': 'auto-generated' }
  })
  return true
}

function formatSubmittedAt(value) {
  if (!value) return 'Not available'

  if (typeof value === 'string') {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/)
    if (match) {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
      const hour24 = Number(match[4])
      const hour12 = hour24 % 12 || 12
      const period = hour24 >= 12 ? 'PM' : 'AM'
      return `${months[Number(match[2]) - 1]} ${Number(match[3])}, ${match[1]}, ${hour12}:${match[5]} ${period} PHT`
    }
  }

  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not available'

  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).format(date) + ' PHT'
}

async function getLogoAttachment() {
  const logoPaths = [
    path.join(process.cwd(), 'public', 'images', 'felcris-centrale-logo.jpg'),
    path.join(process.cwd(), '.output', 'public', 'images', 'felcris-centrale-logo.jpg')
  ]

  for (const logoPath of logoPaths) {
    try {
      return {
        filename: 'felcris-centrale-logo.jpg',
        content: await readFile(logoPath),
        contentType: 'image/jpeg',
        cid: 'felcris-centrale-logo'
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        console.warn('Unable to load the Felcris Centrale email logo:', error)
        return null
      }
    }
  }

  console.warn('Felcris Centrale email logo was not found; sending email without it.')
  return null
}