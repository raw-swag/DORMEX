import fs from 'fs';
import { getDatabaseService } from '../db/index.js';
import { InstitutionalAccountsService, InstitutionalAccountSpec } from '../auth/institutionalAccountsService.js';

/**
 * Provision or reconcile initial institutional accounts without hardcoded passwords.
 * Usage:
 *   INSTITUTIONAL_ACCOUNTS_JSON='[...]' npx tsx scripts/provision-institutional-accounts.ts [--send-emails] [--confirm-production]
 *   or --spec-file=<path-to-json>
 *
 * Refuses to execute against NODE_ENV=production without explicit --confirm-production flag.
 */
async function main() {
  const args = process.argv.slice(2);
  const sendActivationEmails = args.includes('--send-emails');
  const confirmProduction = args.includes('--confirm-production');
  const specFileArg = args.find((a) => a.startsWith('--spec-file='));

  if (process.env.NODE_ENV === 'production' && !confirmProduction) {
    console.error('REFUSED: Specify --confirm-production explicitly before mutating a production database.');
    process.exit(1);
  }

  let rawJson = process.env.INSTITUTIONAL_ACCOUNTS_JSON || '';
  if (specFileArg) {
    const filePath = specFileArg.split('=')[1];
    rawJson = fs.readFileSync(filePath, 'utf8');
  }
  if (!rawJson.trim()) {
    console.error('MISSING_SPEC: Provide account specification JSON via INSTITUTIONAL_ACCOUNTS_JSON or --spec-file=<path>.');
    process.exit(1);
  }

  const specs: InstitutionalAccountSpec[] = JSON.parse(rawJson);
  const db = getDatabaseService();
  try {
    const svc = new InstitutionalAccountsService(db);
    const results = await svc.reconcileAccounts(specs, 'system_bootstrap', { sendActivationEmails });
    console.log(
      JSON.stringify(
        results.map((r) => ({
          loginIdentifier: r.loginIdentifier,
          role: r.role,
          action: r.action,
          activationRequired: r.activationRequired,
          activationEmailSent: r.activationEmailSent,
        })),
        null,
        2
      )
    );
  } finally {
    await db.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('PROVISION_ERROR:', err?.message || err);
    process.exit(1);
  });
}
