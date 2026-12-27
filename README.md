# Ayansha Agency — Business Hub

Existing Ayansha Agency static website and secure multi-tenant Business Hub portal.

## Live URLs
- Website: https://ayanshaagency-spec.github.io/ayansha-agency-website/
- Business Hub: https://ayanshaagency-spec.github.io/ayansha-agency-website/portal.html

## Business Hub
- Supabase Auth email/password sign-in, session persistence and password recovery.
- Tenant membership lookup, workspace status validation and multi-workspace switching.
- Role-aware forms and tenant-scoped lead/product/order create, read, update and delete controls (deletion is restricted to owner/admin by UI and RLS).
- Tenant-scoped CRM leads, products, orders and conversation summaries.
- Workspace branding (owner/admin only).
- Platform-admin tenant status controls enforced by a database-side authorization function.
- Data access remains protected by Supabase RLS; browser filters are not treated as a security boundary.

## Deployment
GitHub Pages workflow publishes the static website and portal assets only. The WhatsApp backend remains a separate service under `whatsapp-backend/` and is not published to Pages.

## Supabase configuration
The portal uses the project's publishable key (safe for browser use with correctly configured RLS). Never place a service-role key or Meta/WhatsApp secret in frontend files. Configure Supabase Auth redirect URLs for the production portal URL and local development URL.

The existing Free-plan development workflow can continue without leaked-password protection. Supabase currently reports that optional Auth hardening as disabled; enable it if/when the project plan supports it before onboarding external customers or declaring production security sign-off. This setting is not required to continue ordinary development and testing.

## WhatsApp integration status
The existing webhook service is kept separate. Tenant-aware persistent event ingestion, outbound messaging, per-tenant credentials/templates, retry queue and durable idempotency require a protected server-side integration before WhatsApp can be advertised as live multi-tenant functionality.

## Security notes
- Use strong account passwords and MFA where available.
- Keep all privileged keys in server-side environment variables.
- Test RLS with two separate tenant accounts before onboarding external clients.
- Verify the Auth redirect allow-list before production onboarding.
- Platform admin access is provisioned in a trusted database table, not browser metadata.

## Current implementation scope
The portal remains an MVP workspace interface. Automated CI validates JavaScript syntax and required UI/behavior contracts. Authenticated browser E2E and two-tenant RLS isolation tests require dedicated test accounts and an authenticated browser session; they have not been represented as passed. Billing, payment reconciliation, team invitations, file/logo storage, full audit trail, production WhatsApp inbox/send, custom-domain provisioning and comprehensive end-to-end tests remain follow-up work.
