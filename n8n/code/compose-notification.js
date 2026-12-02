// Builds the message using only the minimal fields Convex sent.
const e = $input.first().json.event;
const dates = e.startDate === e.endDate ? e.startDate : e.startDate + ' to ' + e.endDate;
const lines = {
  'loan.requested': e.counterpartyFirstName + ' would like to borrow your ' + e.tool + ' (' + dates + ').',
  'loan.approved': e.counterpartyFirstName + ' approved your request for the ' + e.tool + ' (' + dates + ').',
  'loan.declined': 'Your request for the ' + e.tool + ' (' + dates + ') was declined.',
  'loan.returned': 'Thanks for returning the ' + e.tool + '. The loan is closed.',
  'loan.cancelled': e.counterpartyFirstName + ' withdrew their request for your ' + e.tool + ' (' + dates + ').',
};
const subjects = {
  'loan.requested': 'New borrow request',
  'loan.approved': 'Request approved',
  'loan.declined': 'Request declined',
  'loan.returned': 'Loan closed',
  'loan.cancelled': 'Request withdrawn',
};
const text = lines[e.event];
if (!text) throw new Error('Unknown event type: ' + e.event);
return [{ json: {
  idempotencyKey: e.idempotencyKey,
  to: e.recipient.email,
  subject: 'LendLoop: ' + subjects[e.event],
  text: 'Hi ' + e.recipient.firstName + ',\n\n' + text + (e.link ? '\n\nOpen LendLoop: ' + e.link : ''),
} }];
