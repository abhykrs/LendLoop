// MOCK REMINDER (runs once per overdue loan). Swap for a Send Email node with
// an n8n SMTP credential. Errors are caught per item and reported back to
// Convex as outcome "failed", so one bad address never hides the others.
const loan = $json;
const base = { loanId: loan.loanId, reminderDate: loan.reminderDate, idempotencyKey: loan.idempotencyKey };
try {
  if (!loan.borrower || !/@/.test(loan.borrower.email)) throw new Error('no valid borrower email');
  const text = 'Hi ' + loan.borrower.firstName + ', the ' + loan.tool + ' you borrowed from ' + loan.lenderFirstName +
    ' was due back on ' + loan.endDate + ' (' + loan.daysOverdue + ' day(s) ago). Please arrange to return it.';
  console.log('[lendloop] reminder -> ' + redactEmail(loan.borrower.email) + ' | ' + text.length + ' chars');
  return { json: { ...base, outcome: 'sent' } };
} catch (err) {
  return { json: { ...base, outcome: 'failed', detail: String(err.message).slice(0, 300) } };
}
