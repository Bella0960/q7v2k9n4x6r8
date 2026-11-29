# MAO Email Delivery Worker

## Purpose

The account Worker sends verification messages through the private service binding
`MAO_EMAIL_DELIVERY`. This isolated Worker performs the provider API call so the
account Worker never receives or stores the provider API key.

Service name: `mao-email-delivery`

Worker config: `wrangler.email.jsonc`

Entrypoint: `worker/email-delivery.js`

## Runtime contract

The service accepts only `POST /send` requests carrying
`x-mao-email-contract: mao-v1` and JSON with:

- `to`: QQ mailbox (`qq.com`, `vip.qq.com`, or `foxmail.com`)
- `fromName`: exactly `Mao`
- `subject`: the approved MAO private-letter subject
- `html` and `text`: the approved original template with the same six-digit code

It rejects arbitrary recipients and generic relay payloads. It has no database,
does not persist messages, and never returns provider response bodies or secrets.
The Worker is configured without a public `workers.dev` endpoint or route; call it
only through the `MAO_EMAIL_DELIVERY` service binding.

## Provider configuration

The implementation uses the Resend-compatible `POST /emails` API contract.
The provider endpoint can be set with `MAO_EMAIL_API_URL`; the default is
`https://api.resend.com/emails`.

Configure these values on the `mao-email-delivery` Worker only:

- Secret `MAO_EMAIL_API_KEY`: send-only provider credential.
- Variable `MAO_EMAIL_FROM_EMAIL`: sender address on a domain verified with the provider.
- Optional variable `MAO_EMAIL_API_URL`: HTTPS endpoint implementing the same request contract.

The sender display name is fixed by code as `Mao`; the private-letter signature
remains `Mao.`. Do not put credentials in Git, issue text, PR descriptions, or chat.

## Cloudflare binding

After the mailer Worker has been deployed and its provider configuration is ready,
configure a service binding on each intended account Worker environment:

- Binding name: `MAO_EMAIL_DELIVERY`
- Service: `mao-email-delivery`

Configure QA first. Do not configure the production Worker as part of this code
change. The account Worker deliberately returns `EMAIL_DELIVERY_NOT_CONFIGURED`
when the binding is absent, so registration fails closed instead of creating an
unverified account.

Provider account ownership, domain verification, API credential creation, and
Cloudflare secret entry must be performed by an adult authorized to manage the
project's external services. Never send the API key to the developer chat.

## Deploy sequence (not executed by this PR)

1. An authorized adult verifies the sender domain with the chosen provider.
2. Set `MAO_EMAIL_API_KEY` as a Worker secret and `MAO_EMAIL_FROM_EMAIL` as a Worker variable.
3. Deploy using `wrangler.email.jsonc`.
4. Add the `MAO_EMAIL_DELIVERY` service binding to the QA account Worker.
5. Run the synthetic email delivery and full account registration tests in QA.
6. Production remains unchanged until a separate release approval.

No Worker deployment, provider account creation, DNS change, or credential operation
is performed by this PR.
