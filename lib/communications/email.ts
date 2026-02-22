import nodemailer from 'nodemailer'

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
})

export async function sendOTPEmail(toEmail: string, otp: string) {
  const htmlTemplate = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Alliance OS - Secure Access</title>
    </head>
    <body style="margin: 0; padding: 0; background-color: #fafafa; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
      <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #fafafa; padding: 40px 0;">
        <tr>
          <td align="center">
            <table width="600" border="0" cellspacing="0" cellpadding="0" style="background-color: #ffffff; border-radius: 24px; overflow: hidden; border: 1px solid #e5e7eb; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
              <!-- Header -->
              <tr>
                <td style="padding: 40px 40px 20px 40px;">
                  <span style="display: inline-block; padding: 4px 12px; background-color: #1e293b; color: #ffffff; font-size: 10px; font-weight: bold; letter-spacing: 0.1em; text-transform: uppercase; border-radius: 4px; margin-bottom: 20px;">Secure Access</span>
                  <h1 style="margin: 0; color: #0f172a; font-size: 28px; font-weight: 800; letter-spacing: -0.02em;">Alliance OS</h1>
                  <p style="margin: 8px 0 0 0; color: #64748b; font-size: 16px;">TB Surveillance Intelligence</p>
                </td>
              </tr>
              
              <!-- Content -->
              <tr>
                <td style="padding: 20px 40px 40px 40px;">
                  <div style="background-color: #f8fafc; border: 1px solid #f1f5f9; border-radius: 20px; padding: 40px; text-align: center;">
                    <p style="margin: 0 0 24px 0; color: #475569; font-size: 14px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em;">Your Verification Code</p>
                    <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace; font-size: 48px; font-weight: 800; color: #0f172a; letter-spacing: 0.2em; margin-bottom: 24px;">
                      ${otp}
                    </div>
                    <p style="margin: 0; color: #94a3b8; font-size: 12px; font-weight: 500;">This code will expire in 10 minutes.</p>
                  </div>
                </td>
              </tr>
              
              <!-- Footer -->
              <tr>
                <td style="padding: 0 40px 40px 40px; border-top: 1px solid #f1f5f9;">
                  <p style="margin: 24px 0 0 0; color: #94a3b8; font-size: 12px; line-height: 1.6;">
                    If you didn't request this code, you can safely ignore this email. This is an automated message from the Alliance OS secure notification system.
                  </p>
                </td>
              </tr>
            </table>
            
            <table width="600" border="0" cellspacing="0" cellpadding="0">
              <tr>
                <td style="padding: 24px 0; text-align: center;">
                  <p style="margin: 0; color: #cbd5e1; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.1em;">Proprietary System • Restricted Use</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `

  await transporter.sendMail({
    from: `"Alliance OS" <${process.env.EMAIL_USER}>`,
    to: toEmail,
    subject: `[SECURE] ${otp} is your access code`,
    html: htmlTemplate
  })
}