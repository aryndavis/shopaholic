// Sends sign-in codes through Resend (resend.com). Without RESEND_API_KEY (local development) the code is printed
// to the terminal instead, so you can still sign in.
export async function sendLoginCode(email: string, code: string): Promise<void> {
  const key = process.env.RESEND_API_KEY
  const from = process.env.EMAIL_FROM ?? 'Shopaholic <login@shopaholic.arynlynn.com>'
  if (!key) {
    if (process.env.CONTEXT === 'production') throw new Error('RESEND_API_KEY is not set')
    console.log(`\n  Shopaholic sign-in code for ${email}: ${code}\n`)
    return
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from,
      to: email,
      subject: `${code} is your Shopaholic code`,
      text: `Your Shopaholic sign-in code is ${code}.\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.`,
      html: `<div style="font-family:system-ui,sans-serif;font-size:16px;color:#2a0f45">
        <p>Your Shopaholic sign-in code is</p>
        <p style="font-size:34px;font-weight:700;letter-spacing:8px;margin:8px 0 16px">${code}</p>
        <p style="color:#6b5a7a">It works for 10 minutes. If you didn&rsquo;t ask for it, you can ignore this email.</p></div>`,
    }),
  })
  if (!response.ok) throw new Error(`Resend answered ${response.status}`)
}
