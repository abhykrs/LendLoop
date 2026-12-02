const res = $input.first().json;
if (!Array.isArray(res.loans)) throw new Error('Unexpected response from Convex /n8n/overdue-loans');
console.log('[lendloop] ' + res.loans.length + ' overdue loan(s) for ' + res.date);
return res.loans.map((loan) => ({ json: loan }));
