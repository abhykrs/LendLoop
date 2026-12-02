// Signed GET to Convex: the body is empty and the scope binds it to this endpoint.
return [{ json: { url: CONVEX + '/n8n/overdue-loans', headers: signedHeaders('overdue-loans', '') } }];
